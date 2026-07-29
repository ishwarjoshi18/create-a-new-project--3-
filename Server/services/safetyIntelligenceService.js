const User = require("../models/User");

const { daysBetween } = require("../utils/geo");

const {
    TRUST_SCORE,
    SAFETY_LEVEL_RULES,
    SAFETY_BADGE_RULES,
    BADGES,
    isNightTime
} = require("../constants/safety");

// ==========================================
// Pure Calculations
// ==========================================
//
// These are side-effect free and independently testable.

const clampTrustScore = (score) =>
    Math.min(TRUST_SCORE.MAX, Math.max(TRUST_SCORE.MIN, score));

const resolveSafetyLevel = (trustScore, totalSafeJourneys) => {

    const score = trustScore ?? TRUST_SCORE.INITIAL;
    const journeys = totalSafeJourneys || 0;

    const match = SAFETY_LEVEL_RULES.find(
        (rule) => score >= rule.minTrustScore && journeys >= rule.minSafeJourneys
    );

    return match.level;
};

const resolveSafetyBadge = (trustScore) =>
    SAFETY_BADGE_RULES.find(
        (rule) => (trustScore ?? TRUST_SCORE.INITIAL) >= rule.minTrustScore
    ).badge;

// Consecutive calendar days with at least one safe journey.
//   same day  -> unchanged (multiple journeys in a day do not inflate it)
//   next day  -> +1
//   otherwise -> reset to 1
const computeDayStreak = (lastSafeJourney, currentDayStreak, now = new Date()) => {

    if (!lastSafeJourney) return 1;

    const gap = daysBetween(lastSafeJourney, now);

    if (gap === 0) return currentDayStreak || 1;

    if (gap === 1) return (currentDayStreak || 0) + 1;

    return 1;
};

// Returns the full badge list the user should hold. Already-unlocked badges
// keep their original unlockedAt, and are never revoked.
const evaluateBadges = (user) => {

    const existing = new Map((user.badges || []).map((b) => [b.code, b]));

    return BADGES
        .filter((badge) => existing.has(badge.code) || badge.isUnlocked(user))
        .map((badge) => existing.get(badge.code) || {
            code: badge.code,
            name: badge.name,
            unlockedAt: new Date()
        });
};

// ==========================================
// Derived State Sync
// ==========================================
//
// Recomputes safetyLevel, the legacy safetyBadge and achievement badges from
// whatever the user document currently holds, and writes only when something
// actually changed.
//
// The whole badge array is $set rather than $push-ed, which makes unlocking
// idempotent: replaying it can never duplicate a badge.

const syncDerivedState = async (user) => {

    if (!user) return null;

    const safetyLevel = resolveSafetyLevel(user.trustScore, user.totalSafeJourneys);
    const safetyBadge = resolveSafetyBadge(user.trustScore);
    const badges = evaluateBadges(user);

    const unlockedNow = badges
        .filter((badge) => !(user.badges || []).some((b) => b.code === badge.code))
        .map((badge) => badge.code);

    const changed =
        safetyLevel !== user.safetyLevel ||
        safetyBadge !== user.safetyBadge ||
        unlockedNow.length > 0;

    if (!changed) {
        return { safetyLevel, safetyBadge, badges, unlockedNow: [] };
    }

    await User.updateOne(
        { _id: user._id },
        { $set: { safetyLevel, safetyBadge, badges } }
    );

    return { safetyLevel, safetyBadge, badges, unlockedNow };
};

// Re-syncs achievements for a user by id. Used by flows that change badge
// inputs without touching journey stats, e.g. linking a guardian.
const syncAchievementsById = async (userId) => {

    const user = await User.findById(userId).lean();

    return syncDerivedState(user);
};

// ==========================================
// Journey Start
// ==========================================
//
// Counts the journey and flags night travel. A missing user is a no-op:
// journey flows must never crash on an orphaned record.

const recordJourneyStart = async (userId, journey) => {

    const night = isNightTime(journey.startedAt || new Date());

    const user = await User.findByIdAndUpdate(
        userId,
        {
            $inc: {
                "stats.totalJourneys": 1,
                "stats.nightJourneys": night ? 1 : 0
            }
        },
        { new: true }
    ).lean();

    return syncDerivedState(user);
};

// ==========================================
// SOS Triggered
// ==========================================
//
// Trust score penalty, both streaks reset, emergency counters incremented.
// Uses an aggregation pipeline so the clamp is applied atomically server-side
// rather than read-modify-write.

const recordEmergency = async (userId) => {

    const user = await User.findByIdAndUpdate(
        userId,
        [
            {
                $set: {
                    safetyStreak: 0,
                    currentDayStreak: 0,
                    emergencyCount: {
                        $add: [{ $ifNull: ["$emergencyCount", 0] }, 1]
                    },
                    "stats.emergencyJourneys": {
                        $add: [{ $ifNull: ["$stats.emergencyJourneys", 0] }, 1]
                    },
                    trustScore: {
                        $max: [
                            TRUST_SCORE.MIN,
                            {
                                $add: [
                                    { $ifNull: ["$trustScore", TRUST_SCORE.INITIAL] },
                                    TRUST_SCORE.SOS_TRIGGERED
                                ]
                            }
                        ]
                    }
                }
            }
        ],
        { new: true, updatePipeline: true }
    ).lean();

    return syncDerivedState(user);
};

// ==========================================
// Journey Completion
// ==========================================
//
// credited = true  -> confirmSafeArrival: awards trust score and streaks.
// credited = false -> endJourney: records journey statistics only, matching
//                     the existing behaviour where ending a journey never
//                     credited safety stats.

const recordJourneyCompletion = async (userId, journey, { credited }) => {

    const user = await User.findById(userId)
        .select(
            "trustScore safetyStreak longestSafetyStreak currentDayStreak " +
            "longestDayStreak totalSafeJourneys lastSafeJourney stats badges " +
            "safetyLevel safetyBadge guardianIds"
        )
        .lean();

    if (!user) return null;

    const distanceMeters = journey.distanceMeters || 0;
    const durationSeconds = journey.durationSeconds || 0;

    const completedJourneys = (user.stats?.completedJourneys || 0) + 1;
    const totalDurationSeconds = (user.stats?.totalDurationSeconds || 0) + durationSeconds;

    const increments = {
        "stats.completedJourneys": 1,
        "stats.totalDistanceMeters": distanceMeters,
        "stats.totalDurationSeconds": durationSeconds
    };

    const updates = {
        "stats.averageJourneyDurationSeconds": Math.round(
            totalDurationSeconds / completedJourneys
        )
    };

    if (credited) {

        const now = new Date();

        // A journey that went through SOS and still ended safely is worth
        // more than a routine arrival.
        const trustDelta = journey.hadEmergency
            ? TRUST_SCORE.EMERGENCY_RESOLVED
            : TRUST_SCORE.SAFE_JOURNEY;

        const safetyStreak = (user.safetyStreak || 0) + 1;

        const currentDayStreak = computeDayStreak(
            user.lastSafeJourney,
            user.currentDayStreak,
            now
        );

        increments["totalSafeJourneys"] = 1;

        Object.assign(updates, {
            trustScore: clampTrustScore((user.trustScore ?? TRUST_SCORE.INITIAL) + trustDelta),
            safetyStreak,
            longestSafetyStreak: Math.max(user.longestSafetyStreak || 0, safetyStreak),
            currentDayStreak,
            longestDayStreak: Math.max(user.longestDayStreak || 0, currentDayStreak),
            lastSafeJourney: now
        });
    }

    const updated = await User.findByIdAndUpdate(
        userId,
        { $inc: increments, $set: updates },
        { new: true }
    ).lean();

    return syncDerivedState(updated);
};

module.exports = {
    clampTrustScore,
    resolveSafetyLevel,
    resolveSafetyBadge,
    computeDayStreak,
    evaluateBadges,
    syncDerivedState,
    syncAchievementsById,
    recordJourneyStart,
    recordEmergency,
    recordJourneyCompletion
};
