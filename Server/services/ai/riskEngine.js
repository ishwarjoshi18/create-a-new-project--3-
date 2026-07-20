const {
    resolveRiskLevel,
    describeTimeOfDay,
    TIME_WINDOWS,
    DAY_NAMES
} = require("../../constants/ai");

// ==========================================
// Deterministic Journey Risk Engine
// ==========================================
//
// Computes risk from facts the system actually holds. Every factor carries an
// explicit weight and a human-readable reason, so the output is auditable and
// reproducible.
//
// The LLM layer may only REPHRASE these factors — it never invents them and
// never changes the score. That is what makes "do not make up information"
// enforceable rather than a hope.
//
// Score is 0-100, higher = riskier.

// Travel modes carry different exposure. Walking alone is the most exposed;
// enclosed private transport the least.
const MODE_EXPOSURE = {
    Walk: 14,
    Bike: 10,
    Auto: 8,
    Bus: 6,
    Metro: 5,
    Cab: 6,
    Car: 2
};

const factor = (code, label, weight, detail) => ({ code, label, weight, detail });

// ==========================================
// Individual Factors
// ==========================================

const timeFactors = (now) => {

    const hour = now.getHours();
    const day = now.getDay();
    const out = [];

    const isNight = hour >= TIME_WINDOWS.NIGHT_START || hour < TIME_WINDOWS.NIGHT_END;
    const isEvening = !isNight && hour >= TIME_WINDOWS.EVENING_START;

    if (isNight) {
        out.push(factor(
            "NIGHT_TRAVEL",
            "Night travel",
            22,
            `Travelling at ${describeTimeOfDay(hour).toLowerCase()} (${hour}:00) means fewer people around.`
        ));
    } else if (isEvening) {
        out.push(factor(
            "EVENING_TRAVEL",
            "After-dark travel",
            10,
            "Light is fading and streets get quieter."
        ));
    }

    // Late nights at the end of the week are statistically rowdier.
    const isWeekendNight = isNight && (day === 5 || day === 6 || day === 0);

    if (isWeekendNight) {
        out.push(factor(
            "WEEKEND_NIGHT",
            "Weekend night",
            6,
            `${DAY_NAMES[day]} nights tend to be busier and less predictable.`
        ));
    }

    return out;
};

const modeFactors = (travelMode, now) => {

    const exposure = MODE_EXPOSURE[travelMode];

    if (exposure === undefined) return [];

    const hour = now.getHours();
    const isNight = hour >= TIME_WINDOWS.NIGHT_START || hour < TIME_WINDOWS.NIGHT_END;

    const out = [];

    if (exposure >= 8) {
        out.push(factor(
            "EXPOSED_TRAVEL_MODE",
            `Travelling by ${travelMode.toLowerCase()}`,
            isNight ? exposure + 6 : exposure,
            `${travelMode} leaves you more exposed than enclosed transport.`
        ));
    }

    return out;
};

const weatherFactors = (weather) => {

    if (!weather || weather.severity <= 0) return [];

    const weights = { 1: 5, 2: 12, 3: 20 };

    return [factor(
        "WEATHER",
        weather.description,
        weights[weather.severity] || 5,
        `${weather.description} reduces visibility and slows movement.`
    )];
};

const guardianFactors = (guardianCount) => {

    if (guardianCount === 0) {
        return [factor(
            "NO_GUARDIANS",
            "No guardians in your circle",
            18,
            "Nobody would be alerted if you triggered an SOS."
        )];
    }

    if (guardianCount === 1) {
        return [factor(
            "SINGLE_GUARDIAN",
            "Only one guardian",
            6,
            "A second guardian gives you a backup if the first is unreachable."
        )];
    }

    return [];
};

const trustFactors = (user) => {

    const out = [];
    const trustScore = user?.trustScore ?? 100;

    // A depressed trust score means recent emergencies — worth flagging.
    if (trustScore < 60) {
        out.push(factor(
            "LOW_TRUST_SCORE",
            "Recent safety incidents",
            12,
            `Your trust score is ${trustScore}, which reflects recent emergencies.`
        ));
    } else if (trustScore < 80) {
        out.push(factor(
            "REDUCED_TRUST_SCORE",
            "Reduced trust score",
            6,
            `Your trust score is ${trustScore}.`
        ));
    }

    return out;
};

const historyFactors = (history) => {

    const out = [];

    if (!history || history.totalJourneys === 0) {
        out.push(factor(
            "FIRST_JOURNEY",
            "First tracked journey",
            8,
            "We have no journey history yet to learn your patterns from."
        ));
        return out;
    }

    // Emergencies in the recent past are a genuine signal.
    if (history.emergencyRate >= 0.25) {
        out.push(factor(
            "EMERGENCY_HISTORY",
            "Emergencies on recent journeys",
            15,
            `${history.emergencyJourneys} of your last ${history.totalJourneys} journeys involved an SOS.`
        ));
    }

    // Travelling at an hour the user rarely travels at.
    if (history.unusualHour) {
        out.push(factor(
            "UNUSUAL_TIME",
            "Unusual travel time for you",
            7,
            "You don't normally travel at this hour."
        ));
    }

    return out;
};

const distanceFactors = (distanceMeters) => {

    if (!distanceMeters || distanceMeters < 15000) return [];

    return [factor(
        "LONG_JOURNEY",
        "Long journey",
        8,
        `This trip is roughly ${(distanceMeters / 1000).toFixed(1)} km.`
    )];
};

// ==========================================
// Mitigating Signals
// ==========================================
//
// Facts that genuinely REDUCE risk. Negative weights.

const mitigatingFactors = ({ user, guardianCount, now }) => {

    const out = [];
    const hour = now.getHours();
    const isDaytime = hour >= 7 && hour < 18;

    if (isDaytime) {
        out.push(factor(
            "DAYTIME",
            "Daytime travel",
            -8,
            "Daylight hours are your safest travel window."
        ));
    }

    if (guardianCount >= 3) {
        out.push(factor(
            "STRONG_CIRCLE",
            "Strong guardian circle",
            -6,
            `${guardianCount} guardians would be alerted instantly.`
        ));
    }

    if ((user?.trustScore ?? 0) >= 95 && (user?.totalSafeJourneys ?? 0) >= 5) {
        out.push(factor(
            "PROVEN_RECORD",
            "Strong safety record",
            -5,
            `${user.totalSafeJourneys} safe journeys completed.`
        ));
    }

    return out;
};

// ==========================================
// Recommendations
// ==========================================
//
// Mapped directly from the factors that actually fired, so advice is always
// tied to a real reason.

const RECOMMENDATION_MAP = {
    NIGHT_TRAVEL: [
        "Share your live location with your guardians before you set off",
        "Stick to well-lit main roads and avoid shortcuts"
    ],
    EVENING_TRAVEL: ["Let a guardian know your expected arrival time"],
    WEEKEND_NIGHT: ["Avoid isolated stretches and stay where there are people"],
    EXPOSED_TRAVEL_MODE: ["Keep your phone charged and SOS within reach"],
    WEATHER: ["Allow extra travel time and watch your footing"],
    NO_GUARDIANS: ["Add at least one guardian before travelling — nobody can be alerted right now"],
    SINGLE_GUARDIAN: ["Add a second guardian as a backup"],
    LOW_TRUST_SCORE: ["Consider travelling with someone you trust"],
    REDUCED_TRUST_SCORE: ["Keep your guardians informed of this trip"],
    EMERGENCY_HISTORY: ["Confirm safe arrival as soon as you get there"],
    UNUSUAL_TIME: ["Tell a guardian why and when you're travelling"],
    FIRST_JOURNEY: ["Confirm safe arrival at the end so SHEild can learn your patterns"],
    LONG_JOURNEY: ["Plan a check-in partway through the journey"]
};

const BASELINE_RECOMMENDATIONS = [
    "Keep SOS ready — one tap alerts your whole circle",
    "Confirm safe arrival when you reach your destination"
];

const buildRecommendations = (firedFactors) => {

    const recommendations = [];

    for (const f of firedFactors) {
        for (const rec of RECOMMENDATION_MAP[f.code] || []) {
            if (!recommendations.includes(rec)) recommendations.push(rec);
        }
    }

    for (const rec of BASELINE_RECOMMENDATIONS) {
        if (!recommendations.includes(rec)) recommendations.push(rec);
    }

    return recommendations.slice(0, 6);
};

// ==========================================
// Confidence
// ==========================================
//
// Reflects how much real data backed the assessment, NOT how certain the
// model feels. Missing weather or an empty history genuinely lowers it.

const computeConfidence = ({ weather, history, guardianCountKnown }) => {

    let confidence = 55;

    if (weather) confidence += 15;
    if (guardianCountKnown) confidence += 10;

    if (history?.totalJourneys >= 10) confidence += 20;
    else if (history?.totalJourneys >= 3) confidence += 12;
    else if (history?.totalJourneys >= 1) confidence += 5;

    return Math.max(0, Math.min(100, confidence));
};

// ==========================================
// Public Entry Point
// ==========================================

const assessRisk = ({
    travelMode,
    distanceMeters,
    user,
    guardianCount = 0,
    history,
    weather,
    now = new Date()
}) => {

    const all = [
        ...timeFactors(now),
        ...modeFactors(travelMode, now),
        ...weatherFactors(weather),
        ...guardianFactors(guardianCount),
        ...trustFactors(user),
        ...historyFactors(history),
        ...distanceFactors(distanceMeters),
        ...mitigatingFactors({ user, guardianCount, now })
    ];

    const raw = all.reduce((sum, f) => sum + f.weight, 0);

    // Baseline of 20, floored at 5: no journey is ever risk-free, so we never
    // report a near-zero score however favourable the conditions.
    const riskScore = Math.max(5, Math.min(100, Math.round(20 + raw)));

    const concerns = all.filter((f) => f.weight > 0);
    const positives = all.filter((f) => f.weight < 0);

    return {
        riskScore,
        riskLevel: resolveRiskLevel(riskScore),
        confidence: computeConfidence({
            weather,
            history,
            guardianCountKnown: Number.isFinite(guardianCount)
        }),
        reasons: concerns
            .sort((a, b) => b.weight - a.weight)
            .map((f) => ({ label: f.label, detail: f.detail })),
        positives: positives.map((f) => ({ label: f.label, detail: f.detail })),
        recommendations: buildRecommendations(concerns),
        factors: all.map((f) => ({ code: f.code, weight: f.weight })),
        context: {
            timeOfDay: describeTimeOfDay(now.getHours()),
            dayOfWeek: DAY_NAMES[now.getDay()],
            travelMode: travelMode || null,
            weather: weather?.description || null,
            guardianCount
        }
    };
};

module.exports = {
    assessRisk,
    MODE_EXPOSURE
};
