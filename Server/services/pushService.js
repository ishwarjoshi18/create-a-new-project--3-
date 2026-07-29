// Firebase Cloud Messaging delivery.
//
// The only module that talks to FCM. Everything above it (notificationService,
// the controllers, the scheduler) deals in notifications; this deals in
// devices.
//
// Two rules hold everywhere in here:
//
//   1. A push failure is never fatal. The notification row is already in
//      MongoDB before this runs, so a dead FCM key costs delivery speed, not
//      the alert itself.
//   2. Tokens that FCM reports as permanently invalid are deleted. Without
//      that the token table only grows, and every future send wastes a slot on
//      a device that uninstalled months ago.

const DeviceToken = require("../models/DeviceToken");

const { getMessaging, isPushConfigured, getPushStatus } = require("../config/firebaseAdmin");
const { NOTIFICATION_AUDIENCE, NOTIFICATION_SEVERITY } = require("../constants/notification");

// sendEachForMulticast caps at 500 tokens per call.
const FCM_BATCH_SIZE = 500;

// Error codes that mean "this token will never work again". Anything else
// (quota, transient network, internal) is left alone so a blip does not
// unregister a live device.
const DEAD_TOKEN_CODES = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
    "messaging/invalid-argument"
]);

// ==========================================
// Token lookup
// ==========================================

const tokensForUser = async (userId) => {

    if (!userId) return [];

    const rows = await DeviceToken.find({
        userId,
        audience: NOTIFICATION_AUDIENCE.USER
    })
        .select("token")
        .lean();

    return rows.map((row) => row.token);
};

const tokensForGuardian = async (guardianId) => {

    if (!guardianId) return [];

    const rows = await DeviceToken.find({
        guardianId,
        audience: NOTIFICATION_AUDIENCE.GUARDIAN
    })
        .select("token")
        .lean();

    return rows.map((row) => row.token);
};

// ==========================================
// Registration
// ==========================================
//
// Upsert on the token, so re-registering the same browser is idempotent, and
// so a token that FCM has reassigned to a different account on a shared device
// moves to the new owner instead of delivering to the previous one.

const registerToken = async ({
    token,
    audience,
    userId = null,
    guardianId = null,
    platform = "web",
    userAgent = ""
}) => {

    const update = {
        token,
        audience,
        // Explicitly cleared, not merely omitted: a reassigned token must not
        // keep pointing at the previous owner.
        userId: audience === NOTIFICATION_AUDIENCE.USER ? userId : null,
        guardianId: audience === NOTIFICATION_AUDIENCE.GUARDIAN ? guardianId : null,
        platform,
        userAgent: String(userAgent || "").slice(0, 300),
        lastSeenAt: new Date()
    };

    return DeviceToken.findOneAndUpdate(
        { token },
        { $set: update },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
};

const unregisterToken = async (token) => {

    if (!token) return 0;

    const result = await DeviceToken.deleteOne({ token });

    return result.deletedCount || 0;
};

// Drops every token belonging to an owner. Used on account deletion; also the
// right call for a "sign out of all devices" action.
const unregisterAllForOwner = async ({ userId, guardianId }) => {

    const filter = userId ? { userId } : guardianId ? { guardianId } : null;

    if (!filter) return 0;

    const result = await DeviceToken.deleteMany(filter);

    return result.deletedCount || 0;
};

// ==========================================
// Message building
// ==========================================
//
// FCM data payloads must be flat string->string. Anything not already a string
// is coerced here rather than at each call site, because a number slipped into
// `data` makes FCM reject the whole message with an opaque invalid-argument.

const toStringMap = (data = {}) => {

    const out = {};

    for (const [key, value] of Object.entries(data)) {

        if (value === undefined || value === null) continue;

        out[key] = typeof value === "string" ? value : String(value);
    }

    return out;
};

// An SOS must break through Do Not Disturb and ring immediately; a routine
// check-in must not. On Android that is the difference between "high" and
// "normal" priority plus a dedicated high-importance channel, which the app
// declares on its side.
const isUrgent = (severity) => severity === NOTIFICATION_SEVERITY.DANGER;

const buildMessage = ({ title, body, data = {}, severity, actions = [] }) => {

    const urgent = isUrgent(severity);

    const payload = toStringMap({
        ...data,
        severity,
        // Actions travel as JSON in the data payload so a background handler
        // (service worker / notification channel) can render the same buttons
        // the in-app row shows.
        actions: JSON.stringify(
            actions.map(({ action, label, style }) => ({ action, label, style }))
        )
    });

    return {
        notification: { title, body },
        data: payload,

        android: {
            priority: urgent ? "high" : "normal",
            notification: {
                title,
                body,
                // Channels must already exist on the device; the app creates
                // them at startup. "sos_alerts" is the one configured to bypass
                // Do Not Disturb.
                channelId: urgent ? "sos_alerts" : "sheild_alerts",
                priority: urgent ? "max" : "default",
                sound: urgent ? "siren" : "default",
                defaultVibrateTimings: !urgent,
                // Long, insistent pattern for an emergency.
                vibrateTimingsMillis: urgent
                    ? [0, 800, 300, 800, 300, 800]
                    : undefined
            }
        },

        apns: {
            headers: {
                // 10 = deliver immediately. 5 = may be throttled by the OS.
                "apns-priority": urgent ? "10" : "5",
                ...(urgent ? { "apns-push-type": "alert" } : {})
            },
            payload: {
                aps: {
                    alert: { title, body },
                    sound: urgent ? "siren.caf" : "default",
                    // Surfaces the alert even while the phone is locked and
                    // focus mode is on.
                    ...(urgent ? { "interruption-level": "critical" } : {})
                }
            }
        },

        webpush: {
            headers: { Urgency: urgent ? "high" : "normal" },
            notification: {
                title,
                body,
                icon: "/icons/sheild-192.png",
                badge: "/icons/sheild-badge.png",
                // requireInteraction keeps an SOS on screen until it is acted
                // on, instead of auto-dismissing after a few seconds.
                requireInteraction: urgent,
                vibrate: urgent ? [800, 300, 800, 300, 800] : [200],
                tag: urgent ? "sheild-sos" : undefined
            },
            fcmOptions: {
                link: data.link || "/notifications"
            }
        }
    };
};

// ==========================================
// Sending
// ==========================================

const chunk = (items, size) => {

    const out = [];

    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }

    return out;
};

// Removes tokens FCM has told us are dead. Runs after every send.
const pruneDeadTokens = async (tokens, responses) => {

    const dead = responses
        .map((response, index) => (
            !response.success && DEAD_TOKEN_CODES.has(response.error?.code)
                ? tokens[index]
                : null
        ))
        .filter(Boolean);

    if (!dead.length) return 0;

    await DeviceToken.deleteMany({ token: { $in: dead } });

    return dead.length;
};

/**
 * Pushes one notification to a set of device tokens.
 *
 * Never throws. Returns a delivery report the caller can persist:
 *   { attempted, sent, failed, skipped, pruned, reason }
 */
const sendToTokens = async (tokens, notification) => {

    const unique = [...new Set((tokens || []).filter(Boolean))];

    const report = {
        attempted: unique.length,
        sent: 0,
        failed: 0,
        pruned: 0,
        skipped: false,
        reason: ""
    };

    if (!unique.length) {
        report.skipped = true;
        report.reason = "No registered devices for this recipient";
        return report;
    }

    const messaging = getMessaging();

    if (!messaging) {
        report.skipped = true;
        report.reason = getPushStatus().reason;
        return report;
    }

    const message = buildMessage(notification);

    for (const batch of chunk(unique, FCM_BATCH_SIZE)) {

        try {

            const result = await messaging.sendEachForMulticast({
                ...message,
                tokens: batch
            });

            report.sent += result.successCount;
            report.failed += result.failureCount;
            report.pruned += await pruneDeadTokens(batch, result.responses);

        } catch (error) {

            // A whole-batch failure (auth, network, malformed message). Counted
            // as failed so the caller can record it, then execution continues.
            report.failed += batch.length;
            report.reason = error.message;

            console.error("⚠️  FCM batch send failed:", error.message);
        }
    }

    return report;
};

const sendToUser = async (userId, notification) =>
    sendToTokens(await tokensForUser(userId), notification);

const sendToGuardian = async (guardianId, notification) =>
    sendToTokens(await tokensForGuardian(guardianId), notification);

module.exports = {
    registerToken,
    unregisterToken,
    unregisterAllForOwner,
    tokensForUser,
    tokensForGuardian,
    sendToTokens,
    sendToUser,
    sendToGuardian,
    isPushConfigured,
    getPushStatus
};
