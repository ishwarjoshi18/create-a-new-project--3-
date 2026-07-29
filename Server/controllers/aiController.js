const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const aiService = require("../services/aiService");

const {
    validateRiskRequest,
    validateAssistantRequest,
    validateSummaryRequest
} = require("../validators/aiValidator");

// ==========================================
// AI Controllers
// ==========================================
//
// Thin: every decision lives in services/aiService.js. The service never
// throws for AI-specific problems (it degrades to the deterministic engine),
// so anything reaching the error handler here is a genuine fault.

// ==========================================
// Phase 1 — Pre-Journey Risk Analysis
// ==========================================
//
// Creates nothing. Safe to call as often as the UI likes.

const analyzeJourneyRisk = asyncHandler(async (req, res) => {

    const { startLocation, destination, travelMode } = validateRiskRequest(req.body);

    const analysis = await aiService.analyzeJourneyRisk({
        userId: req.user.id,
        startLocation,
        destination,
        travelMode
    });

    if (!analysis) {
        throw ApiError.notFound("User not found");
    }

    return sendSuccess(res, {
        message: "Risk analysis complete",
        data: { analysis }
    });
});

// ==========================================
// Phase 2 — Safety Assistant
// ==========================================

const askAssistant = asyncHandler(async (req, res) => {

    const { question } = validateAssistantRequest(req.body);

    const reply = await aiService.askAssistant({
        userId: req.user.id,
        question
    });

    if (!reply) {
        throw ApiError.notFound("User not found");
    }

    return sendSuccess(res, { data: { reply } });
});

// ==========================================
// Phase 3 — Journey Summary
// ==========================================

const getJourneySummary = asyncHandler(async (req, res) => {

    const { journeyId } = validateSummaryRequest(req.params);

    const summary = await aiService.summarizeJourney({
        userId: req.user.id,
        journeyId
    });

    if (!summary) {
        throw ApiError.notFound("Journey not found");
    }

    return sendSuccess(res, { data: { summary } });
});

// ==========================================
// Phase 4 — Dashboard Insights
// ==========================================

const getInsights = asyncHandler(async (req, res) => {

    const result = await aiService.getInsights({ userId: req.user.id });

    if (!result) {
        throw ApiError.notFound("User not found");
    }

    return sendSuccess(res, { data: result });
});

// ==========================================
// Status
// ==========================================

const getStatus = asyncHandler(async (req, res) =>
    sendSuccess(res, { data: { ai: aiService.getStatus() } })
);

module.exports = {
    analyzeJourneyRisk,
    askAssistant,
    getJourneySummary,
    getInsights,
    getStatus
};
