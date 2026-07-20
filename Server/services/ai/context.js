const mongoose = require("mongoose");

const User = require("../../models/User");
const Guardian = require("../../models/Guardian");
const Journey = require("../../models/Journey");

const { DAY_NAMES, describeTimeOfDay } = require("../../constants/ai");

// ==========================================
// Grounding Context
// ==========================================
//
// Everything the AI layer is allowed to reason about comes from here, and
// every value is read from the database. Nothing in this file is invented,
// which is what lets the prompts forbid the model from adding facts.

const HISTORY_SAMPLE = 50;

// ==========================================
// Journey History Statistics
// ==========================================

const summarizeHistory = (journeys, now = new Date()) => {

    const totalJourneys = journeys.length;

    if (!totalJourneys) {
        return {
            totalJourneys: 0,
            safeJourneys: 0,
            emergencyJourneys: 0,
            emergencyRate: 0,
            unusualHour: false,
            hourHistogram: {},
            dayStats: [],
            safestDay: null,
            commonTimeOfDay: null,
            travelModes: []
        };
    }

    const safeJourneys = journeys.filter((j) => j.safeArrivalConfirmed).length;
    const emergencyJourneys = journeys.filter((j) => j.hadEmergency).length;

    // Hour-of-day distribution, used to spot journeys at unusual times.
    const hourHistogram = {};
    const dayBuckets = {};
    const modeBuckets = {};

    for (const journey of journeys) {

        const at = new Date(journey.startedAt || journey.createdAt);
        const hour = at.getHours();
        const day = at.getDay();

        hourHistogram[hour] = (hourHistogram[hour] || 0) + 1;

        dayBuckets[day] = dayBuckets[day] || { total: 0, safe: 0, emergency: 0 };
        dayBuckets[day].total += 1;
        if (journey.safeArrivalConfirmed) dayBuckets[day].safe += 1;
        if (journey.hadEmergency) dayBuckets[day].emergency += 1;

        const mode = journey.travelMode || "Unknown";
        modeBuckets[mode] = (modeBuckets[mode] || 0) + 1;
    }

    const dayStats = Object.entries(dayBuckets).map(([day, stats]) => ({
        day: DAY_NAMES[Number(day)],
        ...stats,
        safeRate: stats.total ? Math.round((stats.safe / stats.total) * 100) : 0
    }));

    // "Safest day" only means something with enough journeys behind it.
    const safestDay = dayStats
        .filter((d) => d.total >= 2)
        .sort((a, b) => b.safeRate - a.safeRate || b.total - a.total)[0] || null;

    // Which part of the day this user travels in most.
    const timeBuckets = {};
    for (const [hour, count] of Object.entries(hourHistogram)) {
        const label = describeTimeOfDay(Number(hour));
        timeBuckets[label] = (timeBuckets[label] || 0) + count;
    }

    const commonTimeOfDay =
        Object.entries(timeBuckets).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    // Unusual hour: enough history to have a pattern, and this hour is absent.
    const currentHour = now.getHours();
    const unusualHour =
        totalJourneys >= 5 && !hourHistogram[currentHour];

    const travelModes = Object.entries(modeBuckets)
        .map(([travelMode, journeysCount]) => ({
            travelMode,
            journeys: journeysCount,
            percentage: Math.round((journeysCount / totalJourneys) * 100)
        }))
        .sort((a, b) => b.journeys - a.journeys);

    return {
        totalJourneys,
        safeJourneys,
        emergencyJourneys,
        emergencyRate: emergencyJourneys / totalJourneys,
        unusualHour,
        hourHistogram,
        dayStats,
        safestDay,
        commonTimeOfDay,
        travelModes
    };
};

// ==========================================
// User Context
// ==========================================

const gatherUserContext = async (userId, { now = new Date() } = {}) => {

    const [user, guardians, journeys] = await Promise.all([
        User.findById(userId).lean(),
        Guardian.find({ linkedUser: userId })
            .select("guardianName relation isRegistered")
            .lean(),
        Journey.find({ userId: new mongoose.Types.ObjectId(userId) })
            .sort({ createdAt: -1 })
            .limit(HISTORY_SAMPLE)
            .select(
                "status travelMode startedAt createdAt safeArrivalConfirmed " +
                "hadEmergency distanceMeters durationSeconds riskLevel"
            )
            .lean()
    ]);

    if (!user) return null;

    return {
        user: {
            fullName: user.fullName,
            sheildId: user.sheildId,
            trustScore: user.trustScore ?? 100,
            safetyLevel: user.safetyLevel ?? "Beginner",
            safetyBadge: user.safetyBadge ?? "Bronze",
            safetyStreak: user.safetyStreak ?? 0,
            longestSafetyStreak: user.longestSafetyStreak ?? 0,
            currentDayStreak: user.currentDayStreak ?? 0,
            totalSafeJourneys: user.totalSafeJourneys ?? 0,
            emergencyCount: user.emergencyCount ?? 0,
            badges: (user.badges || []).map((b) => b.name),
            stats: user.stats || {}
        },
        guardians: {
            count: guardians.length,
            registered: guardians.filter((g) => g.isRegistered).length,
            list: guardians.map((g) => ({
                name: g.guardianName,
                relation: g.relation
            }))
        },
        history: summarizeHistory(journeys, now)
    };
};

// ==========================================
// Active Journey Context
// ==========================================

const getActiveJourney = async (userId) =>
    Journey.findOne({
        userId,
        status: { $in: ["Active", "Emergency"] }
    }).lean();

module.exports = {
    gatherUserContext,
    getActiveJourney,
    summarizeHistory
};
