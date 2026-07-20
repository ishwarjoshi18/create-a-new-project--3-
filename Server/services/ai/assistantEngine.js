const { describeTimeOfDay } = require("../../constants/ai");

// ==========================================
// Deterministic Safety Assistant
// ==========================================
//
// Answers built from the user's real SHEild data. This runs whether or not an
// LLM is configured, and doubles as the grounding material handed to the model
// when one is.
//
// Every answer here is composed from context fields — none of it is generic
// filler pretending to be personal.

// Patterns are deliberately plural-tolerant ("guardians", "tips", "hospitals").
// A trailing \b after a singular noun silently fails to match its plural,
// which sends real questions to the generic fallback.
const INTENTS = [
    {
        id: "emergency",
        patterns: /\b(emergency|emergencies|sos|help me|danger|attack|unsafe right now|being followed|scared)\b/i
    },
    { id: "route_safety", patterns: /\b(routes?|is this safe|safe to go|risky?|journey safe)\b/i },
    { id: "nearby", patterns: /\b(police|hospitals?|stations?|pharmac(y|ies)|nearby|nearest)\b/i },
    { id: "guardians", patterns: /\b(guardians?|circle|contacts?|who is alerted|family|friends?)\b/i },
    { id: "night", patterns: /\b(night|dark|late|evening|after hours)\b/i },
    { id: "location", patterns: /\b(location|track(ing)?|shar(e|ing)|live)\b/i },
    { id: "progress", patterns: /\b(trust score|streaks?|badges?|level|progress|how am i doing)\b/i },
    { id: "tips", patterns: /\b(tips?|advice|safety|precautions?|how (can|do) i)\b/i },
    { id: "greeting", patterns: /^\s*(hi|hello|hey|good (morning|evening|afternoon))\b/i },
    { id: "thanks", patterns: /\b(thanks?|thank you|cheers)\b/i }
];

const detectIntent = (question) => {
    for (const intent of INTENTS) {
        if (intent.patterns.test(question)) return intent.id;
    }
    return "fallback";
};

// ==========================================
// Answer Builders
// ==========================================

const answerEmergency = (ctx) => {
    const { guardians } = ctx;
    const lines = [
        "If you are in immediate danger, contact your local emergency services right now.",
    ];

    if (ctx.activeJourney) {
        lines.push(
            `You have an active journey, so you can tap SOS on the Emergency screen — that alerts ${guardians.count} guardian${guardians.count === 1 ? "" : "s"} with your live location.`
        );
    } else if (guardians.count > 0) {
        lines.push(
            `Start a journey to enable SOS, or call one of your ${guardians.count} guardian${guardians.count === 1 ? "" : "s"} directly from your Guardian Circle.`
        );
    } else {
        lines.push(
            "You don't have any guardians yet, so SHEild has nobody to alert. Add one as soon as you're safe."
        );
    }

    lines.push("Move towards a well-lit place with people around you and stay on a call if you can.");
    return lines.join(" ");
};

const answerRouteSafety = (ctx) => {
    if (ctx.activeJourney) {
        const j = ctx.activeJourney;
        return [
            `Your active journey to ${j.destination?.address || "your destination"} is currently rated ${j.riskLevel} risk (safety score ${j.safetyScore}).`,
            j.travelMode ? `You're travelling by ${j.travelMode.toLowerCase()}.` : "",
            "SHEild is sharing your live location with your guardians until you confirm safe arrival."
        ].filter(Boolean).join(" ");
    }

    return [
        "SHEild assesses a route when you start a journey — it factors in the time of day, your travel mode, the weather and your own journey history.",
        "Start a journey from the Start Journey screen and you'll get a risk level with specific precautions before you set off."
    ].join(" ");
};

const answerNearby = (ctx) => {
    const j = ctx.activeJourney;

    if (!j) {
        return "Nearby police stations and hospitals are shown once you start a journey. SHEild doesn't hold live location data outside an active journey.";
    }

    const police = j.nearbyPolice?.length || 0;
    const hospitals = j.nearbyHospitals?.length || 0;

    if (police === 0 && hospitals === 0) {
        return "SHEild doesn't currently have nearby place data for this journey — the maps lookup isn't returning results. For urgent help, contact your local emergency number directly.";
    }

    const parts = [];
    if (police) parts.push(`${police} police station${police === 1 ? "" : "s"}`);
    if (hospitals) parts.push(`${hospitals} hospital${hospitals === 1 ? "" : "s"}`);

    return `On your current journey SHEild has found ${parts.join(" and ")} near your route. You can see them on the Start Journey screen with directions.`;
};

const answerGuardians = (ctx) => {
    const { guardians } = ctx;

    if (guardians.count === 0) {
        return "You don't have any guardians yet. Your Guardian Circle is who gets alerted with your live location when you trigger SOS — adding at least two is the single most useful thing you can do right now.";
    }

    const names = guardians.list.map((g) => `${g.name} (${g.relation})`).join(", ");

    return [
        `You have ${guardians.count} guardian${guardians.count === 1 ? "" : "s"}: ${names}.`,
        guardians.registered > 0
            ? `${guardians.registered} of them ${guardians.registered === 1 ? "has" : "have"} registered and can watch your journeys.`
            : "None of them have registered yet — share your SHEild ID so they can sign in.",
        guardians.count < 2 ? "I'd suggest adding one more as a backup." : ""
    ].filter(Boolean).join(" ");
};

const answerNight = (ctx) => {
    const hour = new Date().getHours();
    const now = describeTimeOfDay(hour);

    return [
        `It's currently ${now.toLowerCase()}.`,
        "For travelling after dark: stick to well-lit main roads, share your live location before you leave, keep your phone charged, and avoid shortcuts through quiet areas.",
        ctx.guardians.count > 0
            ? `Your ${ctx.guardians.count} guardian${ctx.guardians.count === 1 ? "" : "s"} will be alerted the moment you trigger SOS.`
            : "Add a guardian first — right now nobody would be alerted."
    ].join(" ");
};

const answerLocation = (ctx) => {
    if (ctx.activeJourney) {
        return "Your live location is being shared with your guardians right now and updates automatically while your journey is active. It stops when you confirm safe arrival.";
    }
    return "When you start a journey, SHEild shares your live location with your guardian circle and keeps it updated until you confirm safe arrival. Nothing is shared outside an active journey.";
};

const answerProgress = (ctx) => {
    const u = ctx.user;

    return [
        `Your trust score is ${u.trustScore}/100 and you're at ${u.safetyLevel} level.`,
        u.totalSafeJourneys > 0
            ? `You've completed ${u.totalSafeJourneys} safe journey${u.totalSafeJourneys === 1 ? "" : "s"}, with a current streak of ${u.safetyStreak}.`
            : "You haven't completed a journey yet — your first one will start building your score.",
        u.badges.length > 0 ? `You've earned ${u.badges.length} badge${u.badges.length === 1 ? "" : "s"}.` : ""
    ].filter(Boolean).join(" ");
};

const answerTips = (ctx) => {
    const tips = [
        "Share your journey with a guardian before you set off, not after.",
        "Keep SOS reachable — one tap alerts your whole circle with your location.",
        "Prefer busy, well-lit routes over shorter quiet ones, especially after dark.",
        "Confirm safe arrival at the end so your circle knows you're fine."
    ];

    if (ctx.guardians.count === 0) {
        tips.unshift("Add at least one guardian — nobody can be alerted for you right now.");
    }

    return `A few things that make the biggest difference: ${tips.slice(0, 4).join(" ")}`;
};

const answerGreeting = (ctx) =>
    `Hi ${ctx.user.fullName?.split(" ")[0] || "there"}. I can help with route safety, emergency steps, your guardian circle, or night-travel precautions. What's on your mind?`;

const answerThanks = () =>
    "Anytime. Stay safe out there, and reach out whenever you need guidance.";

const answerFallback = () =>
    "I can help with route safety, what to do in an emergency, sharing your live location, managing your guardian circle, or night-travel precautions. Which would you like?";

const BUILDERS = {
    emergency: answerEmergency,
    route_safety: answerRouteSafety,
    nearby: answerNearby,
    guardians: answerGuardians,
    night: answerNight,
    location: answerLocation,
    progress: answerProgress,
    tips: answerTips,
    greeting: answerGreeting,
    thanks: answerThanks,
    fallback: answerFallback
};

// ==========================================
// Public Entry Point
// ==========================================

const buildAnswer = (question, ctx) => {

    const intent = detectIntent(question);

    return {
        intent,
        answer: (BUILDERS[intent] || answerFallback)(ctx),
        isEmergency: intent === "emergency"
    };
};

module.exports = {
    buildAnswer,
    detectIntent
};
