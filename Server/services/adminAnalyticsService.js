// Admin analytics (Module 7).
//
// Platform-wide figures, distinct from the per-user analytics in
// analyticsService. Nothing here is scoped to a caller — that is the point —
// so every function in this file is reachable only behind adminMiddleware.
//
// The honesty rule from journeySummaryService applies here too: a figure that
// cannot be computed is null, not zero. "Average response: 0 min" reads as
// instant guardian response when it actually means nobody responded at all,
// and an operations dashboard that lies in that direction is dangerous.

const mongoose = require("mongoose");

const Guardian = require("../models/Guardian");
const Incident = require("../models/Incident");
const Journey = require("../models/Journey");
const JourneyEvent = require("../models/JourneyEvent");
const Media = require("../models/Media");
const User = require("../models/User");

const { startOfDay, daysAgo } = require("../utils/geo");
const { TIMELINE_EVENTS } = require("../constants/timeline");
const { MODERATION_STATUS } = require("../constants/incident");

const SERVER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const ACTIVE_STATUSES = ["Active", "Emergency"];

// "Active user" means someone who actually did something in the window —
// started a journey or filed a report. Counting registered accounts instead
// would report a number that only ever grows and tells an operator nothing.
const ACTIVITY_WINDOW_DAYS = 30;

// ==========================================
// Headline cards
// ==========================================

const getOverview = async () => {

    const todayStart = startOfDay(new Date());
    const activeSince = daysAgo(ACTIVITY_WINDOW_DAYS);

    const [
        reportsToday,
        reportsVerified,
        reportsPending,
        sosToday,
        openJourneys,
        totalUsers,
        totalGuardians,
        activeJourneyUsers,
        activeReporters,
        mediaCount,
        responseStats
    ] = await Promise.all([
        Incident.countDocuments({ createdAt: { $gte: todayStart } }),
        Incident.countDocuments({ moderationStatus: MODERATION_STATUS.VERIFIED }),
        Incident.countDocuments({ moderationStatus: MODERATION_STATUS.PENDING }),

        // Counted from timeline events rather than the Journey flag: a journey
        // can carry only one hadEmergency, so two SOS events on one journey
        // would be undercounted.
        JourneyEvent.countDocuments({
            type: TIMELINE_EVENTS.SOS_TRIGGERED,
            at: { $gte: todayStart }
        }),

        Journey.countDocuments({ status: { $in: ACTIVE_STATUSES } }),
        User.countDocuments({}),
        Guardian.countDocuments({}),

        Journey.distinct("userId", { createdAt: { $gte: activeSince } }),
        Incident.distinct("reportedBy", { createdAt: { $gte: activeSince } }),

        Media.countDocuments({ deletedAt: null }),
        computeAverageResponse(activeSince)
    ]);

    // Union, not sum: a user who both travelled and reported is one person.
    const activeUsers = new Set([
        ...activeJourneyUsers.map(String),
        ...activeReporters.map(String)
    ]).size;

    return {
        reportsToday,
        reportsVerified,
        reportsPending,
        sosToday,
        openJourneys,
        totalUsers,
        totalGuardians,
        activeUsers,
        activeWindowDays: ACTIVITY_WINDOW_DAYS,
        mediaCount,
        // null when no SOS in the window was ever acknowledged.
        averageResponseSeconds: responseStats.averageSeconds,
        respondedIncidents: responseStats.responded,
        unacknowledgedSos: responseStats.unacknowledged
    };
};

// ==========================================
// Guardian response time
// ==========================================
//
// For each SOS, the gap to the first guardian acknowledgement on the same
// journey. An SOS nobody acknowledged contributes to `unacknowledged`, never
// to the average — treating it as a zero or as an infinite delay would both
// distort the figure, and the count of them is the more useful number anyway.

const computeAverageResponse = async (since) => {

    const [sosEvents, ackEvents] = await Promise.all([
        JourneyEvent.find({ type: TIMELINE_EVENTS.SOS_TRIGGERED, at: { $gte: since } })
            .select("journeyId at")
            .sort({ at: 1 })
            .lean(),
        JourneyEvent.find({ type: TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED, at: { $gte: since } })
            .select("journeyId at")
            .sort({ at: 1 })
            .lean()
    ]);

    if (!sosEvents.length) {
        return { averageSeconds: null, responded: 0, unacknowledged: 0 };
    }

    // Acknowledgements grouped by journey, oldest first.
    const acksByJourney = new Map();

    for (const ack of ackEvents) {
        const key = String(ack.journeyId);
        if (!acksByJourney.has(key)) acksByJourney.set(key, []);
        acksByJourney.get(key).push(new Date(ack.at).getTime());
    }

    let totalSeconds = 0;
    let responded = 0;
    let unacknowledged = 0;

    for (const sos of sosEvents) {

        const raisedAt = new Date(sos.at).getTime();
        const acks = acksByJourney.get(String(sos.journeyId)) || [];

        // The first acknowledgement AFTER this SOS. An earlier one belongs to
        // a previous emergency on the same journey.
        const ack = acks.find((time) => time >= raisedAt);

        if (ack === undefined) {
            unacknowledged += 1;
            continue;
        }

        totalSeconds += (ack - raisedAt) / 1000;
        responded += 1;
    }

    return {
        averageSeconds: responded > 0 ? Math.round(totalSeconds / responded) : null,
        responded,
        unacknowledged
    };
};

// ==========================================
// Time series
// ==========================================
//
// One helper for all three granularities. Mongo buckets in the server's
// timezone so a day here means the same day the rest of the app displays —
// $dateToString in UTC would shift every bucket by the offset.

const BUCKET_FORMAT = {
    daily: "%Y-%m-%d",
    weekly: "%Y-W%V",
    monthly: "%Y-%m"
};

const seriesFor = async (Model, { granularity, days, dateField = "createdAt", match = {} }) => {

    const from = startOfDay(daysAgo(days - 1));

    const rows = await Model.aggregate([
        { $match: { ...match, [dateField]: { $gte: from } } },
        {
            $group: {
                _id: {
                    $dateToString: {
                        format: BUCKET_FORMAT[granularity] || BUCKET_FORMAT.daily,
                        date: `$${dateField}`,
                        timezone: SERVER_TIMEZONE
                    }
                },
                count: { $sum: 1 }
            }
        },
        { $sort: { _id: 1 } }
    ]);

    return rows.map((row) => ({ bucket: row._id, count: row.count }));
};

/**
 * Reports, SOS events and journeys over time, at one granularity.
 *
 * Buckets with no activity are absent rather than back-filled: the three
 * series share an x-axis built by the client from their union, and
 * back-filling three separate series server-side would triple the payload for
 * mostly zeros.
 */
const getCharts = async ({ granularity = "daily", days = 30 } = {}) => {

    const [reports, sos, journeys, verified] = await Promise.all([
        seriesFor(Incident, { granularity, days }),
        seriesFor(JourneyEvent, {
            granularity,
            days,
            dateField: "at",
            match: { type: TIMELINE_EVENTS.SOS_TRIGGERED }
        }),
        seriesFor(Journey, { granularity, days }),
        seriesFor(Incident, {
            granularity,
            days,
            match: { moderationStatus: MODERATION_STATUS.VERIFIED }
        })
    ]);

    return { granularity, days, reports, sos, journeys, verified };
};

// ==========================================
// Breakdowns
// ==========================================

const getBreakdowns = async (days = 30) => {

    const from = startOfDay(daysAgo(days - 1));

    const [byCategory, byModeration, guardianActivity] = await Promise.all([
        Incident.aggregate([
            { $match: { createdAt: { $gte: from } } },
            { $group: { _id: "$category", count: { $sum: 1 } } },
            { $sort: { count: -1 } }
        ]),
        Incident.aggregate([
            { $group: { _id: "$moderationStatus", count: { $sum: 1 } } }
        ]),
        JourneyEvent.aggregate([
            {
                $match: {
                    at: { $gte: from },
                    type: {
                        $in: [
                            TIMELINE_EVENTS.GUARDIAN_CONNECTED,
                            TIMELINE_EVENTS.GUARDIAN_VIEWED,
                            TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED
                        ]
                    }
                }
            },
            { $group: { _id: "$type", count: { $sum: 1 } } }
        ])
    ]);

    const guardian = guardianActivity.reduce((out, row) => {
        out[row._id] = row.count;
        return out;
    }, {});

    return {
        byCategory: byCategory.map((r) => ({ category: r._id, count: r.count })),
        byModerationStatus: byModeration.reduce((out, row) => {
            out[row._id || "pending"] = row.count;
            return out;
        }, {}),
        guardianActivity: {
            connected: guardian[TIMELINE_EVENTS.GUARDIAN_CONNECTED] || 0,
            viewed: guardian[TIMELINE_EVENTS.GUARDIAN_VIEWED] || 0,
            acknowledged: guardian[TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED] || 0,
            total: guardianActivity.reduce((sum, row) => sum + row.count, 0)
        }
    };
};

// ==========================================
// Dashboard
// ==========================================

const getDashboard = async ({ granularity = "daily", days = 30 } = {}) => {

    const [overview, charts, breakdowns] = await Promise.all([
        getOverview(),
        getCharts({ granularity, days }),
        getBreakdowns(days)
    ]);

    return { overview, charts, breakdowns, generatedAt: new Date() };
};

module.exports = {
    getDashboard,
    getOverview,
    getCharts,
    getBreakdowns,
    computeAverageResponse
};
