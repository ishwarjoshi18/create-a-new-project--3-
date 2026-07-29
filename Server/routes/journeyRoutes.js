const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/authMiddleware");
const { ROLES } = require("../utils/token");
const { journeyStartLimiter } = require("../middleware/rateLimiter");

const {
    startJourney,
    getCurrentJourney,
    updateLiveLocation,
    endJourney,
    getJourneyHistory,
    triggerSOS,
    confirmSafeArrival,
    confirmSafetyCheck
} = require("../controllers/journeyController");

// ==========================================
// Journey Routes
// ==========================================
//
// Every route requires a valid user token, and each handler additionally
// verifies ownership:
//   * sheildId in the body/URL must match the token's own sheildId
//   * journeyId mutations must target a journey owned by the caller
//
// Request and response shapes are unchanged — only the Authorization header
// is newly required.

router.use(authMiddleware, requireRole(ROLES.USER));

// Start Journey
// Throttled: each start makes billable Directions and Places calls.
router.post("/start", journeyStartLimiter, startJourney);

// Get Current Active Journey
router.get("/current/:sheildId", getCurrentJourney);

// Update Live Location
router.put("/update-location", updateLiveLocation);

// End Journey
router.put("/end", endJourney);

// Confirm Safe Arrival
router.put("/safe-arrival", confirmSafeArrival);

// Answer a scheduled "Are you safe?" check. Keeps the journey ACTIVE — this
// only records that the traveller responded, which is what stops the
// missed-check-in escalation.
router.put("/safety-check", confirmSafetyCheck);

// Trigger Emergency SOS
router.put("/sos", triggerSOS);

// Journey History
router.get("/history/:sheildId", getJourneyHistory);

module.exports = router;
