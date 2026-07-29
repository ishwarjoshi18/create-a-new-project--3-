const mongoose = require("mongoose");

const Journey = require("../models/Journey");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");

const { daysAgo, startOfDay } = require("../utils/geo");
const { ANALYTICS, TRUST_SCORE } = require("../constants/safety");

const {
    resolveSafetyLevel,
    resolveSafetyBadge
} = require("./safetyIntelligenceService");

const EMPTY_WINDOW = {
    totalJourneys: 0,
    completedJourneys: 0,
    safeJourneys: 0,
    emergencyJourneys: 0,
    cancelledJourneys: 0,
    distanceMeters: 0,
    durationSeconds: 0
};

// Percentage to one decimal place, guarding division by zero.
const toPercentage = (part, total) =>
    total > 0 ? Math.round((part / total) * 1000) / 10 : 0;

// ==========================================
// Day Bucketing
// ==========================================
//
// Both sides of the trend join must agree on what "a day" is.
//
// toISOString() would convert local midnight to UTC, which in any non-UTC
// timezone shifts the key onto the wrong calendar day (at UTC+5:30, local
// midnight is 18:30 the PREVIOUS day). So the key is formatted from local
// parts, and Mongo is told to bucket in the same timezone.

const SERVER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

const pad = (value) => String(value).padStart(2, "0");

const toDateKey = (date) => {

    const local = startOfDay(date);

    return `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`;
};

// ==========================================
// Window Aggregation
// ==========================================
//
// Counted from the Journey collection rather than the denormalized counters
// on User, because those counters are lifetime totals and cannot answer
// "within the last N days".
//
// Emergencies are counted via hadEmergency, which survives completion.
// isEmergency/emergencyTime are cleared when a journey ends and would
// under-report history.

const aggregateWindow = async (userId, from) => {

    const [row] = await Journey.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(userId),
                createdAt: { $gte: from }
            }
        },
        {
            $group: {
                _id: null,
                totalJourneys: { $sum: 1 },
                completedJourneys: {
                    $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] }
                },
                // A confirmed safe arrival, not merely a completed journey.
                safeJourneys: {
                    $sum: {
                        $cond: [{ $eq: ["$safeArrivalConfirmed", true] }, 1, 0]
                    }
                },
                emergencyJourneys: {
                    $sum: { $cond: [{ $eq: ["$hadEmergency", true] }, 1, 0] }
                },
                cancelledJourneys: {
                    $sum: { $cond: [{ $eq: ["$status", "Cancelled"] }, 1, 0] }
                },
                distanceMeters: { $sum: { $ifNull: ["$distanceMeters", 0] } },
                durationSeconds: { $sum: { $ifNull: ["$durationSeconds", 0] } }
            }
        },
        { $project: { _id: 0 } }
    ]);

    return { ...EMPTY_WINDOW, ...row };
};

// ==========================================
// Daily Trend
// ==========================================
//
// Days with no journeys are back-filled with zeros so the series is
// continuous and directly chartable.

const aggregateDailyTrend = async (userId, from, days) => {

    const rows = await Journey.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(userId),
                createdAt: { $gte: from }
            }
        },
        {
            $group: {
                _id: {
                    $dateToString: {
                        format: "%Y-%m-%d",
                        date: "$createdAt",
                        timezone: SERVER_TIMEZONE
                    }
                },
                totalJourneys: { $sum: 1 },
                // A confirmed safe arrival, not merely a completed journey.
                safeJourneys: {
                    $sum: {
                        $cond: [{ $eq: ["$safeArrivalConfirmed", true] }, 1, 0]
                    }
                },
                emergencyJourneys: {
                    $sum: { $cond: [{ $eq: ["$hadEmergency", true] }, 1, 0] }
                }
            }
        }
    ]);

    const byDate = new Map(rows.map((row) => [row._id, row]));

    return Array.from({ length: days }, (_, index) => {

        const date = new Date(from);

        date.setDate(date.getDate() + index);

        const key = toDateKey(date);
        const row = byDate.get(key);

        return {
            date: key,
            totalJourneys: row?.totalJourneys || 0,
            safeJourneys: row?.safeJourneys || 0,
            emergencyJourneys: row?.emergencyJourneys || 0
        };
    });
};

// ==========================================
// Travel Mode Breakdown
// ==========================================
//
// Journeys created before travelMode existed have no value; they are grouped
// under "Unknown" rather than being dropped from the totals.

const aggregateTravelModes = async (userId, from) => {

    const rows = await Journey.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(userId),
                createdAt: { $gte: from }
            }
        },
        {
            $group: {
                _id: { $ifNull: ["$travelMode", "Unknown"] },
                journeys: { $sum: 1 },
                safeJourneys: {
                    $sum: { $cond: [{ $eq: ["$safeArrivalConfirmed", true] }, 1, 0] }
                },
                emergencyJourneys: {
                    $sum: { $cond: [{ $eq: ["$hadEmergency", true] }, 1, 0] }
                },
                distanceMeters: { $sum: { $ifNull: ["$distanceMeters", 0] } }
            }
        },
        { $sort: { journeys: -1 } }
    ]);

    const total = rows.reduce((sum, row) => sum + row.journeys, 0);

    return rows.map((row) => ({
        travelMode: row._id,
        journeys: row.journeys,
        safeJourneys: row.safeJourneys,
        emergencyJourneys: row.emergencyJourneys,
        distanceMeters: row.distanceMeters,
        percentage: toPercentage(row.journeys, total)
    }));
};

// ==========================================
// Personal Safety Analytics (Module 6)
// ==========================================
//
// Additive: the weekly/monthly shapes above are untouched. These fill the
// cards the dashboard could not previously answer — longest journey, most
// frequent destination, average safety score and guardian responsiveness.

// The route safety score of a journey, averaged. Journeys created while Maps
// was unavailable stored 0, which is a MISSING value, not a score of zero —
// averaging those in would drag the figure down and report a data gap as a
// safety finding. They are excluded, and the count of what was actually
// averaged is returned so the UI can say "based on N journeys".
const aggregateSafetyScore = async (userId, from) => {

    const [row] = await Journey.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(userId),
                createdAt: { $gte: from },
                safetyScore: { $gt: 0 }
            }
        },
        {
            $group: {
                _id: null,
                averageSafetyScore: { $avg: "$safetyScore" },
                scoredJourneys: { $sum: 1 }
            }
        }
    ]);

    return {
        averageSafetyScore: row ? Math.round(row.averageSafetyScore) : null,
        scoredJourneys: row?.scoredJourneys || 0
    };
};

// The single longest journey by distance in the window.
const findLongestJourney = async (userId, from) => {

    const [journey] = await Journey.find({
        userId,
        createdAt: { $gte: from },
        distanceMeters: { $gt: 0 }
    })
        .sort({ distanceMeters: -1 })
        .limit(1)
        .select("distanceMeters durationSeconds destination startLocation createdAt travelMode")
        .lean();

    if (!journey) return null;

    return {
        journeyId: String(journey._id),
        distanceMeters: journey.distanceMeters,
        durationSeconds: journey.durationSeconds || 0,
        to: journey.destination?.address || "",
        from: journey.startLocation?.address || "",
        travelMode: journey.travelMode || null,
        at: journey.createdAt
    };
};

// Most frequent destination, grouped by address.
//
// Grouped on the address STRING rather than on coordinates: two trips to the
// same place have slightly different GPS fixes and would never group, whereas
// the geocoded address is stable. Journeys with no recorded address are
// skipped rather than collapsing into one "" bucket that would usually win.
const findFrequentDestination = async (userId, from) => {

    const [row] = await Journey.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(userId),
                createdAt: { $gte: from },
                "destination.address": { $nin: [null, ""] }
            }
        },
        {
            $group: {
                _id: "$destination.address",
                visits: { $sum: 1 },
                lastVisit: { $max: "$createdAt" }
            }
        },
        { $sort: { visits: -1, lastVisit: -1 } },
        { $limit: 1 }
    ]);

    if (!row) return null;

    return {
        address: row._id,
        visits: row.visits,
        lastVisit: row.lastVisit
    };
};

// Guardian responsiveness, read from the timeline rather than recomputed:
// the timeline is the record of what guardians actually did, so these counts
// always match what the journey summaries show.
const aggregateGuardianActivity = async (userId, from) => {

    const JourneyEvent = require("../models/JourneyEvent");
    const {
        TIMELINE_EVENTS,
        GUARDIAN_ACTIVITY_EVENTS
    } = require("../constants/timeline");

    const rows = await JourneyEvent.aggregate([
        {
            $match: {
                userId: new mongoose.Types.ObjectId(userId),
                at: { $gte: from },
                type: { $in: GUARDIAN_ACTIVITY_EVENTS }
            }
        },
        { $group: { _id: "$type", count: { $sum: 1 } } }
    ]);

    const byType = rows.reduce((out, row) => {
        out[row._id] = row.count;
        return out;
    }, {});

    return {
        totalResponses: rows.reduce((sum, row) => sum + row.count, 0),
        connected: byType[TIMELINE_EVENTS.GUARDIAN_CONNECTED] || 0,
        viewed: byType[TIMELINE_EVENTS.GUARDIAN_VIEWED] || 0,
        acknowledged: byType[TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED] || 0
    };
};

/**
 * The Personal Safety Analytics dashboard.
 *
 * A superset of the monthly view: it reuses the same window aggregation and
 * adds the cards that needed new queries. Returned under its own key so no
 * existing consumer of getMonthlyAnalytics is affected.
 */
const getSafetyAnalytics = async (userId, days = ANALYTICS.MONTHLY_DAYS) => {

    const from = startOfDay(daysAgo(days - 1));

    const [
        user,
        window,
        trend,
        travelModes,
        safetyScore,
        longestJourney,
        frequentDestination,
        guardianActivity
    ] = await Promise.all([
        loadUser(userId),
        aggregateWindow(userId, from),
        aggregateDailyTrend(userId, from, days),
        aggregateTravelModes(userId, from),
        aggregateSafetyScore(userId, from),
        findLongestJourney(userId, from),
        findFrequentDestination(userId, from),
        aggregateGuardianActivity(userId, from)
    ]);

    return {
        period: { from: from.toISOString(), to: new Date().toISOString(), days },

        cards: {
            totalJourneys: window.totalJourneys,
            safeJourneys: window.safeJourneys,
            totalDistanceMeters: window.distanceMeters,
            totalDurationSeconds: window.durationSeconds,
            // null, not 0, when nothing in the window carried a score.
            averageSafetyScore: safetyScore.averageSafetyScore,
            scoredJourneys: safetyScore.scoredJourneys,
            sosTriggered: window.emergencyJourneys,
            guardianResponses: guardianActivity.totalResponses,
            completionRate: toPercentage(window.completedJourneys, window.totalJourneys),
            safeJourneyRate: toPercentage(window.safeJourneys, window.totalJourneys)
        },

        guardianActivity,
        longestJourney,
        frequentDestination,

        monthlyTrend: trend,
        travelModes,

        trustScore: user.trustScore ?? TRUST_SCORE.INITIAL,
        safetyLevel: user.safetyLevel,
        safetyBadge: user.safetyBadge,
        badges: user.badges || [],
        lifetime: user.stats || {}
    };
};

const loadUser = async (userId) => {

    const user = await User.findById(userId).lean();

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    // Users created before the Safety Intelligence System have none of these
    // fields (Mongoose defaults apply only to new documents). Deriving them on
    // read means analytics are correct even if the backfill has not been run.
    return {
        ...user,
        trustScore: user.trustScore ?? TRUST_SCORE.INITIAL,
        safetyLevel: user.safetyLevel
            || resolveSafetyLevel(user.trustScore, user.totalSafeJourneys),
        safetyBadge: user.safetyBadge || resolveSafetyBadge(user.trustScore)
    };
};

// ==========================================
// Weekly Analytics
// ==========================================

const getWeeklyAnalytics = async (userId, days = ANALYTICS.WEEKLY_DAYS) => {

    const from = startOfDay(daysAgo(days - 1));

    const [user, window, travelModes] = await Promise.all([
        loadUser(userId),
        aggregateWindow(userId, from),
        aggregateTravelModes(userId, from)
    ]);

    return {
        period: {
            from: from.toISOString(),
            to: new Date().toISOString(),
            days
        },

        safeJourneysThisWeek: window.safeJourneys,
        emergencyCount: window.emergencyJourneys,

        currentStreak: user.safetyStreak || 0,
        longestStreak: user.longestSafetyStreak || 0,
        currentDayStreak: user.currentDayStreak || 0,
        longestDayStreak: user.longestDayStreak || 0,

        trustScore: user.trustScore ?? TRUST_SCORE.INITIAL,
        safetyLevel: user.safetyLevel,
        safetyBadge: user.safetyBadge,

        badges: user.badges || [],

        completionRate: toPercentage(window.completedJourneys, window.totalJourneys),

        travelModes,

        thisWeek: {
            totalJourneys: window.totalJourneys,
            completedJourneys: window.completedJourneys,
            emergencyJourneys: window.emergencyJourneys,
            cancelledJourneys: window.cancelledJourneys,
            distanceMeters: window.distanceMeters,
            durationSeconds: window.durationSeconds
        },

        lifetime: user.stats || {}
    };
};

// ==========================================
// Monthly Analytics
// ==========================================

const getMonthlyAnalytics = async (userId, days = ANALYTICS.MONTHLY_DAYS) => {

    const from = startOfDay(daysAgo(days - 1));

    const [user, window, trend, travelModes] = await Promise.all([
        loadUser(userId),
        aggregateWindow(userId, from),
        aggregateDailyTrend(userId, from, days),
        aggregateTravelModes(userId, from)
    ]);

    return {
        period: {
            from: from.toISOString(),
            to: new Date().toISOString(),
            days
        },

        journeyTrend: trend.map(({ date, totalJourneys, safeJourneys }) => ({
            date,
            totalJourneys,
            safeJourneys
        })),

        emergencyTrend: trend.map(({ date, emergencyJourneys }) => ({
            date,
            emergencyJourneys
        })),

        safeJourneyPercentage: toPercentage(window.safeJourneys, window.totalJourneys),
        completionRate: toPercentage(window.completedJourneys, window.totalJourneys),

        travelModes,

        summary: {
            totalJourneys: window.totalJourneys,
            completedJourneys: window.completedJourneys,
            safeJourneys: window.safeJourneys,
            emergencyJourneys: window.emergencyJourneys,
            cancelledJourneys: window.cancelledJourneys,
            distanceMeters: window.distanceMeters,
            durationSeconds: window.durationSeconds
        },

        trustScore: user.trustScore ?? TRUST_SCORE.INITIAL,
        safetyLevel: user.safetyLevel
    };
};

module.exports = {
    getWeeklyAnalytics,
    getMonthlyAnalytics,
    getSafetyAnalytics,
    toPercentage
};
