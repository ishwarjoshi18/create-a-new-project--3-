const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");

const {
    analyzeJourneyRisk,
    askAssistant,
    getJourneySummary,
    getInsights,
    getStatus
} = require("../controllers/aiController");

// ==========================================
// AI Routes
// ==========================================
//
// Every route is authenticated: AI responses are personalised with the
// caller's own trust score, guardians and journey history, so they must never
// be readable by anyone else.

// Provider/health status — useful for debugging which layer answered.
router.get("/status", authMiddleware, getStatus);

// Phase 1 — pre-journey risk analysis (creates nothing)
router.post("/journey-risk", authMiddleware, analyzeJourneyRisk);

// Phase 2 — safety assistant
router.post("/assistant", authMiddleware, askAssistant);

// Phase 3 — post-journey summary
router.get("/journey/:journeyId/summary", authMiddleware, getJourneySummary);

// Phase 4 — dashboard insight cards
router.get("/insights", authMiddleware, getInsights);

module.exports = router;
