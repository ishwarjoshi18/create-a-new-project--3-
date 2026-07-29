const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");

const {
    sendNotification,
    getUserNotifications,
    getGuardianNotifications,
    markNotificationRead,
    markAllRead,
    deleteNotification,
    registerDeviceToken,
    unregisterDeviceToken,
    getNotificationStatus
} = require("../controllers/notificationController");

// ==========================================
// Notification Routes
// ==========================================
//
// Unlike the other routers, these are NOT locked to a single role: a guardian
// reads their alerts with a guardian token and a user reads theirs with a user
// token, through the same middleware. requireRole is therefore deliberately
// absent — the controller resolves the caller's role and derives an ownership
// filter from it, so every query is already scoped to whoever is asking.
//
// Every route requires a valid token of one kind or the other.

router.use(authMiddleware);

// Push registration. Both roles register devices.
router.post("/token", registerDeviceToken);
router.delete("/token", unregisterDeviceToken);

// Delivery diagnostics (is push configured, current unread count).
router.get("/status", getNotificationStatus);

// Manual send — user tokens only, enforced in the controller.
router.post("/send", sendNotification);

// Feeds. Split by role rather than by query parameter so a wrong-token call is
// a clear 403 instead of silently returning an empty list.
router.get("/user", getUserNotifications);
router.get("/guardian", getGuardianNotifications);

// Read state.
//
// read-all is declared BEFORE read/:id. Express matches in order, and although
// these two cannot collide today, keeping the literal path first is what stops
// a future "/read/:id" variant from swallowing it.
router.put("/read-all", markAllRead);
router.put("/read/:id", markNotificationRead);

router.delete("/:id", deleteNotification);

module.exports = router;
