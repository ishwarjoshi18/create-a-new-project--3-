const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");

const {
    getProfile,
    updateProfile,
    getGuardians,
    getWeeklyAnalytics,
    getMonthlyAnalytics
} = require("../controllers/userController");

// ==========================================
// User Routes
// ==========================================
//
// All routes here are authenticated and scoped to the token's own user id,
// so a caller can only ever read or change their own data.

// User Profile
router.get("/profile", authMiddleware, getProfile);

// Update editable profile fields (fullName, email, phone)
router.put("/profile", authMiddleware, updateProfile);

// The caller's guardian circle
router.get("/guardians", authMiddleware, getGuardians);

// Weekly Safety Analytics (rolling 7 days, ?days=N to override)
router.get("/analytics", authMiddleware, getWeeklyAnalytics);

// Monthly Safety Analytics (rolling 30 days, ?days=N to override)
router.get("/analytics/monthly", authMiddleware, getMonthlyAnalytics);

module.exports = router;
