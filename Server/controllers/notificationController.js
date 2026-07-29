const Guardian = require("../models/Guardian");
const Notification = require("../models/Notification");
const User = require("../models/User");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");
const { ROLES } = require("../utils/token");

const notificationService = require("../services/notificationService");
const pushService = require("../services/pushService");

const {
    NOTIFICATION_AUDIENCE,
    NOTIFICATION_STATUS
} = require("../constants/notification");

const {
    validateSendNotification,
    validateTokenRegistration,
    validateNotificationId,
    validateFeedQuery
} = require("../validators/notificationValidator");

// ==========================================
// Caller identity
// ==========================================
//
// These routes serve BOTH account types, which the rest of the API does not:
// a guardian holds a token from /api/guardian/login and a user one from
// /api/auth/login. The two are structurally identical apart from the `role`
// claim, so every handler resolves the caller through here rather than
// assuming req.user is a user.

const isGuardian = (req) => req.user?.role === ROLES.GUARDIAN;

// The Mongo _id the caller's notifications are addressed to.
const callerId = (req) => {

    const id = req.user?.id;

    if (!id) {
        throw ApiError.unauthorized("Access Denied. Token Missing");
    }

    return id;
};

// The filter that selects exactly the notifications this caller may see.
// A guardian sees rows addressed to them; a user sees their own copies. Neither
// can ever match the other's, which is what keeps one guardian from reading
// another guardian's alerts about the same person.
const ownershipFilter = (req) =>
    isGuardian(req)
        ? { guardianId: callerId(req), audience: NOTIFICATION_AUDIENCE.GUARDIAN }
        : { userId: callerId(req), audience: NOTIFICATION_AUDIENCE.USER };

// Applies the optional feed filters on top of ownership.
const buildFeedQuery = (req) => {

    const { limit, skip, status, type, category } = validateFeedQuery(req.query);

    const filter = ownershipFilter(req);

    if (status) filter.status = status;
    if (type) filter.type = type;
    if (category) filter.category = category;

    return { filter, limit, skip };
};

// Shared by both feed endpoints — the only difference between them is which
// ownership filter buildFeedQuery produced.
const respondWithFeed = async (req, res) => {

    const { filter, limit, skip } = buildFeedQuery(req);

    // Counted alongside the page so the bell badge is correct even when the
    // unread items are past the end of the current page.
    const [rows, total, unreadCount] = await Promise.all([
        Notification.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        Notification.countDocuments(filter),
        Notification.countDocuments({
            ...ownershipFilter(req),
            status: NOTIFICATION_STATUS.UNREAD
        })
    ]);

    return sendSuccess(res, {
        data: {
            total,
            unreadCount,
            count: rows.length,
            notifications: rows.map(Notification.toClient)
        }
    });
};

// ==========================================
// POST /api/notifications/send
// ==========================================
//
// Manual send. The caller is always the protected user — a guardian cannot
// broadcast into somebody else's circle — and the recipient is either that
// user's guardians or the user themselves. The userId is taken from the token,
// never from the body, so this endpoint cannot be used to send as someone else.

const sendNotification = asyncHandler(async (req, res) => {

    if (isGuardian(req)) {
        throw ApiError.forbidden("Guardians cannot send notifications");
    }

    const payload = validateSendNotification(req.body);

    const user = await User.findById(callerId(req))
        .select("_id fullName sheildId")
        .lean();

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    const common = {
        journeyId: payload.journeyId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        category: payload.category,
        severity: payload.severity,
        actions: payload.actions,
        data: { ...payload.data, sheildId: user.sheildId, userName: user.fullName }
    };

    const notifications = payload.audience === NOTIFICATION_AUDIENCE.GUARDIAN
        ? await notificationService.notifyGuardians(user._id, common, {
            sheildId: user.sheildId
        })
        : [
            await notificationService.notifyUser(user._id, common, {
                sheildId: user.sheildId
            })
        ].filter(Boolean);

    return sendSuccess(res, {
        status: 201,
        message: notifications.length
            ? "Notification Sent Successfully"
            : "No recipients found for this notification",
        data: {
            delivered: notifications.length,
            notifications
        }
    });
});

// ==========================================
// GET /api/notifications/user
// ==========================================

const getUserNotifications = asyncHandler(async (req, res) => {

    if (isGuardian(req)) {
        throw ApiError.forbidden("Use /api/notifications/guardian with a guardian token");
    }

    return respondWithFeed(req, res);
});

// ==========================================
// GET /api/notifications/guardian
// ==========================================

const getGuardianNotifications = asyncHandler(async (req, res) => {

    if (!isGuardian(req)) {
        throw ApiError.forbidden("Use /api/notifications/user with a user token");
    }

    return respondWithFeed(req, res);
});

// ==========================================
// PUT /api/notifications/read/:id
// ==========================================

const markNotificationRead = asyncHandler(async (req, res) => {

    const { id } = validateNotificationId(req.params);

    // Ownership is part of the query rather than a check after the fetch, so a
    // caller cannot mark somebody else's notification read — and cannot learn
    // that it exists either, since both cases return the same 404.
    const notification = await Notification.findOneAndUpdate(
        { _id: id, ...ownershipFilter(req) },
        {
            $set: {
                status: NOTIFICATION_STATUS.READ,
                readAt: new Date()
            }
        },
        { new: true }
    ).lean();

    if (!notification) {
        throw ApiError.notFound("Notification not found");
    }

    const unreadCount = await Notification.countDocuments({
        ...ownershipFilter(req),
        status: NOTIFICATION_STATUS.UNREAD
    });

    return sendSuccess(res, {
        message: "Notification Marked As Read",
        data: {
            notification: Notification.toClient(notification),
            unreadCount
        }
    });
});

// ==========================================
// PUT /api/notifications/read-all
// ==========================================

const markAllRead = asyncHandler(async (req, res) => {

    const result = await notificationService.markRead(ownershipFilter(req));

    return sendSuccess(res, {
        message: "All Notifications Marked As Read",
        data: {
            updated: result.modifiedCount || 0,
            unreadCount: 0
        }
    });
});

// ==========================================
// DELETE /api/notifications/:id
// ==========================================

const deleteNotification = asyncHandler(async (req, res) => {

    const { id } = validateNotificationId(req.params);

    const notification = await Notification.findOneAndDelete({
        _id: id,
        ...ownershipFilter(req)
    }).lean();

    if (!notification) {
        throw ApiError.notFound("Notification not found");
    }

    return sendSuccess(res, {
        message: "Notification Deleted",
        data: { notificationId: String(notification._id) }
    });
});

// ==========================================
// POST /api/notifications/token
// ==========================================
//
// FCM device registration. Called after the browser or app grants notification
// permission, and again whenever FCM rotates the token.

const registerDeviceToken = asyncHandler(async (req, res) => {

    const { token, platform, userAgent } = validateTokenRegistration(req.body);

    const guardian = isGuardian(req);

    // Confirms the account behind the token still exists before binding a
    // device to it — otherwise a deleted account keeps receiving pushes.
    if (guardian) {

        const exists = await Guardian.exists({ _id: callerId(req) });

        if (!exists) throw ApiError.notFound("Guardian not found");

    } else {

        const exists = await User.exists({ _id: callerId(req) });

        if (!exists) throw ApiError.notFound("User not found");
    }

    await pushService.registerToken({
        token,
        audience: guardian ? NOTIFICATION_AUDIENCE.GUARDIAN : NOTIFICATION_AUDIENCE.USER,
        userId: guardian ? null : callerId(req),
        guardianId: guardian ? callerId(req) : null,
        platform,
        userAgent: userAgent || req.headers["user-agent"] || ""
    });

    return sendSuccess(res, {
        status: 201,
        message: "Device Registered For Notifications",
        data: {
            registered: true,
            // Lets the client tell "registered but push is switched off on the
            // server" from "registered and live", instead of silently never
            // receiving anything.
            pushConfigured: pushService.isPushConfigured()
        }
    });
});

// ==========================================
// DELETE /api/notifications/token
// ==========================================

const unregisterDeviceToken = asyncHandler(async (req, res) => {

    const { token } = validateTokenRegistration(req.body);

    const removed = await pushService.unregisterToken(token);

    return sendSuccess(res, {
        message: "Device Unregistered",
        data: { removed }
    });
});

// ==========================================
// GET /api/notifications/status
// ==========================================
//
// Diagnostics for the settings screen: is push actually wired up, and how many
// unread items does this caller have.

const getNotificationStatus = asyncHandler(async (req, res) => {

    const unreadCount = await Notification.countDocuments({
        ...ownershipFilter(req),
        status: NOTIFICATION_STATUS.UNREAD
    });

    return sendSuccess(res, {
        data: {
            push: pushService.getPushStatus(),
            unreadCount
        }
    });
});

module.exports = {
    sendNotification,
    getUserNotifications,
    getGuardianNotifications,
    markNotificationRead,
    markAllRead,
    deleteNotification,
    registerDeviceToken,
    unregisterDeviceToken,
    getNotificationStatus
};
