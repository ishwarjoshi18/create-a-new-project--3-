const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");

const {
    getTimeline,
    addTimelineEvent,
    getJourneySummary
} = require("../controllers/timelineController");

// ==========================================
// Journey Timeline & Summary Routes
// ==========================================
//
// Mounted at /api/journey, BEFORE journeyRoutes, and this ordering is
// deliberate. journeyRoutes applies requireRole(USER) to everything under it,
// but a guardian must be able to read the timeline of a journey they are
// watching — that is the guardian portal's entire purpose. Express falls
// through to the next matching router when this one has no match, so the
// existing journey routes are reached unchanged.
//
// No path collision with journeyRoutes: its two-segment routes are
// "/current/:sheildId" and "/history/:sheildId", and the routes here require
// the SECOND segment to be the literal "timeline" or "summary".
//
// requireRole is intentionally absent; each handler resolves the caller's role
// and enforces its own access rule:
//   GET  /:id/timeline  — owner OR a guardian linked to the owner
//   POST /:id/timeline  — owner only, and only whitelisted event types
//   GET  /:id/summary   — owner only

router.use(authMiddleware);

router.get("/:id/timeline", getTimeline);
router.post("/:id/timeline", addTimelineEvent);

router.get("/:id/summary", getJourneySummary);

module.exports = router;
