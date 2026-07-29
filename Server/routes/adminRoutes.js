const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const adminMiddleware = require("../middleware/adminMiddleware");

const {
    getQueue,
    applyAction,
    moderateComment,
    getIncidentLog,
    getRecentLog,
    getAnalytics,
    getMeta
} = require("../controllers/adminController");

// ==========================================
// Admin Routes
// ==========================================
//
// Two guards, in this order and never one without the other:
//
//   authMiddleware   — is this a valid token at all
//   adminMiddleware  — does the account behind it hold moderation privilege
//                      RIGHT NOW (read from the database, not the token)
//
// Applied at the router level rather than per route, so a route added later
// cannot accidentally ship unguarded. That failure mode — one unprotected
// admin endpoint among a dozen protected ones — is the realistic way this goes
// wrong, and router-level middleware makes it impossible.

router.use(authMiddleware, adminMiddleware);

// Labels, tones and the caller's own admin identity.
router.get("/meta", getMeta);

// ---- Moderation ----
router.get("/moderation/queue", getQueue);

// Declared before "/moderation/:id/log" so the literal segment wins.
router.get("/moderation/log", getRecentLog);
router.get("/moderation/:id/log", getIncidentLog);

router.post("/moderation/:id/action", applyAction);
router.put("/moderation/:id/comment/:commentId", moderateComment);

// ---- Analytics ----
router.get("/analytics", getAnalytics);

module.exports = router;
