const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/authMiddleware");
const { ROLES } = require("../utils/token");
const { incidentReportLimiter } = require("../middleware/rateLimiter");

const {
    createIncident,
    getMapIncidents,
    getMyIncidents,
    getJourneyIncidents,
    voteIncident,
    addComment,
    deleteComment,
    resolveIncident,
    deleteIncident,
    getCategories
} = require("../controllers/incidentController");

// ==========================================
// Incident Routes
// ==========================================
//
// User tokens only. A guardian watches a journey; they do not file reports
// against somebody else's account, and letting them would make the "reported
// by" attribution ambiguous.
//
// Every handler derives the reporter from the token and scopes writes to it,
// so ownership is never taken from the request body.

router.use(authMiddleware, requireRole(ROLES.USER));

// Category metadata for the map legend and the report form.
router.get("/categories", getCategories);

// The community safety map.
router.get("/map", getMapIncidents);

// The caller's own reports.
router.get("/mine", getMyIncidents);

// Reports filed during one journey. Declared before "/:id"-shaped routes so
// the literal segment is matched first.
router.get("/journey/:id", getJourneyIncidents);

// Filing a report is throttled: it is unauthenticated-adjacent abuse surface
// (anonymous reports) and a flood would poison the map for everyone.
router.post("/", incidentReportLimiter, createIncident);

router.put("/:id/vote", voteIncident);
router.put("/:id/resolve", resolveIncident);

// Community verification comments (Module 4).
router.post("/:id/comments", addComment);
router.delete("/:id/comments/:commentId", deleteComment);

router.delete("/:id", deleteIncident);

module.exports = router;
