// ==========================================
// AI Safety Intelligence Constants
// ==========================================

// Risk score is 0-100 where HIGHER MEANS MORE RISK.
//
// Note this is the inverse of Journey.safetyScore (higher = safer), which is
// the existing pre-AI metric. They are deliberately separate fields.
const RISK_LEVELS = {
    LOW: "Low",
    MEDIUM: "Medium",
    HIGH: "High"
};

const RISK_THRESHOLDS = {
    MEDIUM: 30,
    HIGH: 60
};

const resolveRiskLevel = (score) => {
    if (score >= RISK_THRESHOLDS.HIGH) return RISK_LEVELS.HIGH;
    if (score >= RISK_THRESHOLDS.MEDIUM) return RISK_LEVELS.MEDIUM;
    return RISK_LEVELS.LOW;
};

// ==========================================
// Providers
// ==========================================

const AI_PROVIDERS = {
    GEMINI: "gemini",
    OPENAI: "openai",
    OLLAMA: "ollama",
    NONE: "none"
};

// Wall-clock budget for a single LLM call. The deterministic layer has
// already produced a usable answer, so waiting longer is never worth it.
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 12000);

// ==========================================
// Time Windows
// ==========================================

const TIME_WINDOWS = {
    NIGHT_START: 22,
    NIGHT_END: 5,
    EVENING_START: 19
};

const describeTimeOfDay = (hour) => {
    if (hour >= TIME_WINDOWS.NIGHT_START || hour < TIME_WINDOWS.NIGHT_END) return "Night";
    if (hour >= TIME_WINDOWS.EVENING_START) return "Evening";
    if (hour >= 12) return "Afternoon";
    return "Morning";
};

const DAY_NAMES = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"
];

module.exports = {
    RISK_LEVELS,
    RISK_THRESHOLDS,
    resolveRiskLevel,
    AI_PROVIDERS,
    AI_TIMEOUT_MS,
    TIME_WINDOWS,
    describeTimeOfDay,
    DAY_NAMES
};
