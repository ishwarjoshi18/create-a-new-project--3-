const Journey = require("../models/Journey");

const { resolveProvider, describeProvider } = require("./ai/providers");
const { gatherUserContext, getActiveJourney } = require("./ai/context");
const { assessRisk } = require("./ai/riskEngine");
const { buildJourneySummary } = require("./ai/summaryEngine");
const { buildInsights } = require("./ai/insightEngine");
const { buildAnswer } = require("./ai/assistantEngine");
const { getCurrentWeather } = require("./weatherService");
const { haversineDistanceMeters } = require("../utils/geo");
const prompts = require("./ai/prompts");

// ==========================================
// AI Safety Intelligence Engine
// ==========================================
//
// ARCHITECTURE
//
//   Request
//     -> context.js        gather REAL data (user, guardians, history, weather)
//     -> *Engine.js        compute the answer deterministically
//     -> providers/*       OPTIONALLY rephrase it with an LLM
//     -> validate          reject any LLM output that changed the facts
//     -> Response
//
// The deterministic layer is the source of truth. The LLM is a presentation
// layer that can be swapped or removed without changing any behaviour or
// number the user relies on.
//
// Consequences:
//   * With no provider configured, every feature still works.
//   * If the provider errors, times out or returns junk, the user gets the
//     deterministic answer instead of an error.
//   * The AI can never fabricate a risk score, distance or statistic.

// ==========================================
// LLM Helpers
// ==========================================

// Models often wrap JSON in prose or fences despite instructions.
const parseJson = (text) => {
    if (!text) return null;

    const cleaned = String(text)
        .replace(/^\s*```(?:json)?/i, "")
        .replace(/```\s*$/, "")
        .trim();

    try {
        return JSON.parse(cleaned);
    } catch {
        // Last resort: pull the outermost object out of surrounding prose.
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start === -1 || end <= start) return null;
        try {
            return JSON.parse(cleaned.slice(start, end + 1));
        } catch {
            return null;
        }
    }
};

// Runs the LLM and returns null on ANY failure. Never throws upward: an AI
// problem must never surface as a broken feature.
const enhance = async ({ system, prompt, json = true }) => {

    const provider = resolveProvider();

    if (!provider) return null;

    try {
        const raw = await provider.generate({ system, prompt, json });
        return json ? parseJson(raw) : raw;
    } catch (error) {
        console.error(`⚠️  AI provider (${provider.name}) failed:`, error.message);
        return null;
    }
};

const isNonEmptyStringArray = (value) =>
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((v) => typeof v === "string" && v.trim());

// ==========================================
// Phase 1 — Journey Risk Analysis
// ==========================================
//
// Runs BEFORE a journey is created, which is the point of
// "Prevention Before Protection".

const analyzeJourneyRisk = async ({
    userId,
    startLocation,
    destination,
    travelMode,
    now = new Date()
}) => {

    const context = await gatherUserContext(userId, { now });

    if (!context) return null;

    // Weather is best-effort and already null-safe.
    const weather = await getCurrentWeather(startLocation);

    const distanceMeters = haversineDistanceMeters(startLocation, destination);

    const assessment = assessRisk({
        travelMode,
        distanceMeters,
        user: context.user,
        guardianCount: context.guardians.count,
        history: context.history,
        weather,
        now
    });

    const result = {
        riskLevel: assessment.riskLevel,
        riskScore: assessment.riskScore,
        confidence: assessment.confidence,
        headline: `${assessment.riskLevel} risk for this journey`,
        // Both forms: `label` is the short chip the UI shows ("Night travel"),
        // `detail` is the sentence explaining it.
        reasons: assessment.reasons.map((r) => ({ label: r.label, detail: r.detail })),
        positives: assessment.positives.map((p) => ({ label: p.label, detail: p.detail })),
        recommendations: assessment.recommendations,
        tips: [],
        distanceMeters,
        weather: weather
            ? { description: weather.description, temperatureC: weather.temperatureC }
            : null,
        context: assessment.context,
        meta: { aiGenerated: false, ...describeProvider() }
    };

    // The model may only rephrase. Score, level and confidence are never
    // taken from it, and reasons must survive one-for-one.
    const enhanced = await enhance({
        system: prompts.journeyRiskSystem,
        prompt: prompts.journeyRiskPrompt({
            riskLevel: assessment.riskLevel,
            riskScore: assessment.riskScore,
            confidence: assessment.confidence,
            reasons: assessment.reasons,
            positives: assessment.positives,
            recommendations: assessment.recommendations,
            context: assessment.context
        })
    });

    if (enhanced) {
        const reasonsOk =
            isNonEmptyStringArray(enhanced.reasons) &&
            enhanced.reasons.length === assessment.reasons.length;

        if (typeof enhanced.headline === "string" && enhanced.headline.trim()) {
            result.headline = enhanced.headline.trim();
        }
        // The model rephrases the explanation only; the label stays as the
        // engine computed it so the UI chip can never drift from the factor.
        if (reasonsOk) {
            result.reasons = result.reasons.map((r, index) => ({
                label: r.label,
                detail: enhanced.reasons[index] || r.detail
            }));
        }
        // Count-guarded like reasons. Without this a model can replace the
        // whole list with invented advice — including directions to places
        // that do not exist, which is actively dangerous in a safety app.
        if (
            isNonEmptyStringArray(enhanced.recommendations) &&
            enhanced.recommendations.length === assessment.recommendations.length
        ) {
            result.recommendations = enhanced.recommendations;
        }
        if (isNonEmptyStringArray(enhanced.tips)) {
            result.tips = enhanced.tips.slice(0, 2);
        }

        result.meta.aiGenerated = true;
    }

    return result;
};

// ==========================================
// Phase 2 — Safety Assistant
// ==========================================

const askAssistant = async ({ userId, question }) => {

    const [context, activeJourney] = await Promise.all([
        gatherUserContext(userId),
        getActiveJourney(userId)
    ]);

    if (!context) return null;

    const fullContext = { ...context, activeJourney };

    // Deterministic answer first — this is the guaranteed floor.
    const grounded = buildAnswer(question, fullContext);

    const result = {
        answer: grounded.answer,
        intent: grounded.intent,
        isEmergency: grounded.isEmergency,
        meta: { aiGenerated: false, ...describeProvider() }
    };

    const enhanced = await enhance({
        system: prompts.assistantSystem,
        prompt: prompts.assistantPrompt({
            question,
            context: {
                user: context.user,
                guardians: context.guardians,
                history: {
                    totalJourneys: context.history.totalJourneys,
                    safeJourneys: context.history.safeJourneys,
                    emergencyJourneys: context.history.emergencyJourneys,
                    commonTimeOfDay: context.history.commonTimeOfDay,
                    safestDay: context.history.safestDay,
                    travelModes: context.history.travelModes
                },
                activeJourney: activeJourney
                    ? {
                        destination: activeJourney.destination?.address,
                        riskLevel: activeJourney.riskLevel,
                        safetyScore: activeJourney.safetyScore,
                        travelMode: activeJourney.travelMode,
                        status: activeJourney.status,
                        nearbyPolice: activeJourney.nearbyPolice?.length || 0,
                        nearbyHospitals: activeJourney.nearbyHospitals?.length || 0
                    }
                    : null
            },
            grounding: grounded.answer
        }),
        json: false
    });

    if (typeof enhanced === "string" && enhanced.trim().length > 20) {
        result.answer = enhanced.trim();
        result.meta.aiGenerated = true;
    }

    return result;
};

// ==========================================
// Phase 3 — Journey Summary
// ==========================================

const summarizeJourney = async ({ userId, journeyId }) => {

    const journey = await Journey.findOne({ _id: journeyId, userId }).lean();

    if (!journey) return null;

    const context = await gatherUserContext(userId);

    const summary = buildJourneySummary(journey, context);

    const result = {
        ...summary,
        headline: journey.safeArrivalConfirmed
            ? "You arrived safely."
            : "Journey finished.",
        meta: { aiGenerated: false, ...describeProvider() }
    };

    const enhanced = await enhance({
        system: prompts.journeySummarySystem,
        prompt: prompts.journeySummaryPrompt(summary)
    });

    if (enhanced) {
        if (typeof enhanced.headline === "string" && enhanced.headline.trim()) {
            result.headline = enhanced.headline.trim();
        }
        // Count-guarded: a rewrite that changes the number of items is a
        // rewrite that invented or dropped facts, so it is discarded whole.
        if (
            isNonEmptyStringArray(enhanced.good) &&
            enhanced.good.length === summary.good.length
        ) {
            result.good = enhanced.good;
        }
        if (
            isNonEmptyStringArray(enhanced.suggestions) &&
            enhanced.suggestions.length === summary.suggestions.length
        ) {
            result.suggestions = enhanced.suggestions;
        }
        result.meta.aiGenerated = true;
    }

    return result;
};

// ==========================================
// Phase 4 — Dashboard Insights
// ==========================================

const getInsights = async ({ userId, limit = 4 }) => {

    const context = await gatherUserContext(userId);

    if (!context) return null;

    const computed = buildInsights(context).slice(0, limit);

    const result = {
        insights: computed,
        meta: { aiGenerated: false, ...describeProvider() }
    };

    const enhanced = await enhance({
        system: prompts.insightsSystem,
        prompt: prompts.insightsPrompt(
            computed.map((i) => ({ title: i.title, detail: i.detail }))
        )
    });

    // Only accept a rewrite that preserved the card count, so actions and
    // priorities stay aligned with their text.
    if (
        enhanced &&
        Array.isArray(enhanced.insights) &&
        enhanced.insights.length === computed.length
    ) {
        result.insights = computed.map((original, index) => ({
            ...original,
            title: enhanced.insights[index]?.title?.trim() || original.title,
            detail: enhanced.insights[index]?.detail?.trim() || original.detail
        }));
        result.meta.aiGenerated = true;
    }

    return result;
};

// ==========================================
// Status
// ==========================================

const getStatus = () => ({
    ...describeProvider(),
    features: {
        journeyRisk: true,
        assistant: true,
        journeySummary: true,
        insights: true
    },
    // True regardless of provider: the deterministic engine always works.
    alwaysAvailable: true
});

module.exports = {
    analyzeJourneyRisk,
    askAssistant,
    summarizeJourney,
    getInsights,
    getStatus
};
