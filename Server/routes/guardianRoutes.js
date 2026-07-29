const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/authMiddleware");
const { ROLES } = require("../utils/token");
const { loginLimiter, signupLimiter } = require("../middleware/rateLimiter");

const {
    guardianSignup,
    guardianLogin,
    getGuardianDashboard,
    addGuardian,
    updateGuardian,
    deleteGuardian
} = require("../controllers/guardianController");

// ==========================================
// Guardian Routes
// ==========================================
//
// /signup and /login are necessarily public — they are how a guardian obtains
// a token in the first place. Everything else is authenticated.

// Register Guardian (guardian claims their own account)
router.post("/signup", signupLimiter, guardianSignup);

// Guardian Login
router.post("/login", loginLimiter, guardianLogin);

// Guardian Dashboard — the guardian's own dashboard only.
// Previously open: anyone who knew or guessed a guardianId could read the
// protected user's contact details and live journey location.
router.get(
    "/dashboard/:guardianId",
    authMiddleware,
    requireRole(ROLES.GUARDIAN),
    getGuardianDashboard
);

// ==========================================
// Guardian Management (owner only)
// ==========================================
//
// These are authenticated from the outset: they mutate the caller's circle,
// and each handler additionally verifies the guardian belongs to them.

// Add a guardian to your circle
router.post("/add", authMiddleware, requireRole(ROLES.USER), addGuardian);

// Update a guardian (accepts a Mongo _id or a GRD-xxxxxx guardianId)
router.put("/:id", authMiddleware, requireRole(ROLES.USER), updateGuardian);

// Remove a guardian from your circle
router.delete("/:id", authMiddleware, requireRole(ROLES.USER), deleteGuardian);

module.exports = router;
