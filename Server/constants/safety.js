// ==========================================
// Safety Intelligence Constants
// ==========================================
//
// Single source of truth for every scoring rule, threshold and badge in the
// system. Controllers and services must never hardcode these values.

// ==========================================
// Trust Score
// ==========================================

const TRUST_SCORE = {
    INITIAL: 100,
    MIN: 0,
    MAX: 100,

    SAFE_JOURNEY: 2,
    SOS_TRIGGERED: -20,
    EMERGENCY_RESOLVED: 5
};

// ==========================================
// Safety Levels
// ==========================================
//
// Evaluated top-down: the first level whose thresholds are BOTH met wins.
// Requiring journeys as well as score stops a brand new account from ranking
// highly purely because it starts at a trust score of 100.

const SAFETY_LEVELS = {
    BEGINNER: "Beginner",
    SAFE_EXPLORER: "Safe Explorer",
    SAFETY_CHAMPION: "Safety Champion",
    GUARDIAN_PRO: "Guardian Pro",
    ELITE_TRAVELER: "Elite Traveler"
};

const SAFETY_LEVEL_RULES = [
    { level: SAFETY_LEVELS.ELITE_TRAVELER, minTrustScore: 95, minSafeJourneys: 50 },
    { level: SAFETY_LEVELS.GUARDIAN_PRO, minTrustScore: 90, minSafeJourneys: 25 },
    { level: SAFETY_LEVELS.SAFETY_CHAMPION, minTrustScore: 80, minSafeJourneys: 10 },
    { level: SAFETY_LEVELS.SAFE_EXPLORER, minTrustScore: 60, minSafeJourneys: 3 },
    { level: SAFETY_LEVELS.BEGINNER, minTrustScore: 0, minSafeJourneys: 0 }
];

const SAFETY_LEVEL_VALUES = Object.values(SAFETY_LEVELS);

// ==========================================
// Legacy Safety Badge (Bronze -> Diamond)
// ==========================================
//
// Predates the safety level system and is still returned by existing
// endpoints. Kept intact so nothing that reads user.safetyBadge breaks.

const SAFETY_BADGE_RULES = [
    { badge: "Diamond", minTrustScore: 95 },
    { badge: "Gold", minTrustScore: 85 },
    { badge: "Silver", minTrustScore: 70 },
    { badge: "Bronze", minTrustScore: 0 }
];

// ==========================================
// Night Travel Window
// ==========================================
//
// A journey starting at or after 22:00, or before 05:00, counts as night
// travel. Evaluated against the server's local time.

const NIGHT_WINDOW = {
    START_HOUR: 22,
    END_HOUR: 5
};

const isNightTime = (date) => {

    const hour = new Date(date).getHours();

    return hour >= NIGHT_WINDOW.START_HOUR || hour < NIGHT_WINDOW.END_HOUR;
};

// ==========================================
// Achievement Badges
// ==========================================
//
// Each badge declares its own unlock predicate against the user document, so
// adding a badge means adding one entry here and nothing else.
//
// Badges are permanent: once unlocked they are never revoked, even if the
// underlying stat later drops.

const BADGES = [
    {
        code: "FIRST_JOURNEY",
        name: "First Journey",
        description: "Started your first journey",
        isUnlocked: (user) => (user.stats?.totalJourneys || 0) >= 1
    },
    {
        code: "FIVE_SAFE_JOURNEYS",
        name: "5 Safe Journeys",
        description: "Completed 5 journeys safely",
        isUnlocked: (user) => (user.totalSafeJourneys || 0) >= 5
    },
    {
        code: "TEN_SAFE_JOURNEYS",
        name: "10 Safe Journeys",
        description: "Completed 10 journeys safely",
        isUnlocked: (user) => (user.totalSafeJourneys || 0) >= 10
    },
    {
        code: "SEVEN_DAY_STREAK",
        name: "7 Day Streak",
        description: "Travelled safely 7 days in a row",
        isUnlocked: (user) => (user.longestDayStreak || 0) >= 7
    },
    {
        code: "THIRTY_DAY_STREAK",
        name: "30 Day Streak",
        description: "Travelled safely 30 days in a row",
        isUnlocked: (user) => (user.longestDayStreak || 0) >= 30
    },
    {
        code: "FIRST_GUARDIAN",
        name: "First Guardian Added",
        description: "Linked your first guardian",
        isUnlocked: (user) => (user.guardianIds?.length || 0) >= 1
    },
    {
        code: "NIGHT_TRAVELER",
        name: "Night Traveler",
        description: "Completed a journey during night hours",
        isUnlocked: (user) => (user.stats?.nightJourneys || 0) >= 1
    },
    {
        code: "SAFETY_CHAMPION",
        name: "Safety Champion",
        description: "Reached the Safety Champion level",
        isUnlocked: (user) =>
            (user.trustScore ?? TRUST_SCORE.INITIAL) >= 80 &&
            (user.totalSafeJourneys || 0) >= 10
    }
];

const BADGE_CODES = BADGES.map((badge) => badge.code);

// ==========================================
// Analytics Windows
// ==========================================

const ANALYTICS = {
    WEEKLY_DAYS: 7,
    MONTHLY_DAYS: 30,
    MIN_DAYS: 1,
    MAX_DAYS: 90
};

module.exports = {
    TRUST_SCORE,
    SAFETY_LEVELS,
    SAFETY_LEVEL_RULES,
    SAFETY_LEVEL_VALUES,
    SAFETY_BADGE_RULES,
    NIGHT_WINDOW,
    isNightTime,
    BADGES,
    BADGE_CODES,
    ANALYTICS
};
