const mongoose = require("mongoose");

const {
    NOTIFICATION_TYPE_VALUES,
    NOTIFICATION_STATUS,
    NOTIFICATION_STATUS_VALUES,
    NOTIFICATION_AUDIENCE,
    NOTIFICATION_AUDIENCE_VALUES,
    NOTIFICATION_SEVERITY,
    NOTIFICATION_SEVERITY_VALUES,
    NOTIFICATION_CATEGORIES,
    NOTIFICATION_ACTIONS
} = require("../constants/notification");

// ==========================================
// Action Button (embedded)
// ==========================================
//
// A notification can ask a question ("Are you safe?") and carry its own
// answers. The client maps `action` to an API call; nothing here is executable.

const actionSchema = new mongoose.Schema(
    {
        action: {
            type: String,
            required: true,
            enum: Object.values(NOTIFICATION_ACTIONS)
        },
        label: {
            type: String,
            required: true
        },
        // Styles the button. "danger" is the SOS one.
        style: {
            type: String,
            enum: ["primary", "secondary", "danger"],
            default: "secondary"
        }
    },
    { _id: false }
);

// ==========================================
// Notification
// ==========================================
//
// One row per RECIPIENT, not per event. An SOS on a circle of three produces
// four rows: one per guardian plus the traveller's own copy. That is what makes
// per-guardian read state possible at all — a shared row could only ever record
// "somebody read this".
//
// Delivery to the device is a separate concern (services/pushService). This
// collection is the durable record and the source for the in-app inbox; a push
// that fails to send still leaves the notification here to be read on next open.

const notificationSchema = new mongoose.Schema(
    {
        // The protected user this notification concerns. Always set — even on a
        // guardian's row, because the guardian's whole reason to receive it is
        // this user.
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        // Set only on rows addressed TO a guardian. Null on the traveller's own
        // copy, which is how the two feeds are told apart.
        guardianId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Guardian",
            default: null,
            index: true
        },

        // Denormalized so the guardian feed does not have to populate a
        // Journey just to render a row or deep-link to the map.
        journeyId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Journey",
            default: null,
            index: true
        },

        audience: {
            type: String,
            enum: NOTIFICATION_AUDIENCE_VALUES,
            required: true,
            default: NOTIFICATION_AUDIENCE.USER
        },

        title: {
            type: String,
            required: true,
            trim: true
        },

        message: {
            type: String,
            required: true,
            trim: true
        },

        type: {
            type: String,
            enum: NOTIFICATION_TYPE_VALUES,
            required: true,
            index: true
        },

        category: {
            type: String,
            enum: NOTIFICATION_CATEGORIES,
            default: "journey"
        },

        severity: {
            type: String,
            enum: NOTIFICATION_SEVERITY_VALUES,
            default: NOTIFICATION_SEVERITY.INFO
        },

        status: {
            type: String,
            enum: NOTIFICATION_STATUS_VALUES,
            default: NOTIFICATION_STATUS.UNREAD,
            index: true
        },

        // Buttons rendered on the row ("Yes, I'm Safe" / "Trigger SOS").
        actions: {
            type: [actionSchema],
            default: []
        },

        // Free-form payload the client may need to act on the notification:
        // coordinates for a map link, the SHEild ID, the user's name. Kept as a
        // Map of strings because FCM data payloads are string-only, so anything
        // that cannot round-trip as a string does not belong here.
        data: {
            type: Map,
            of: String,
            default: () => new Map()
        },

        // ==========================
        // Push delivery
        // ==========================
        //
        // Recorded per row so an undelivered alert is diagnosable. A failure is
        // never fatal: the row is still readable in the app.

        pushSent: {
            type: Boolean,
            default: false
        },

        pushSentAt: {
            type: Date
        },

        pushError: {
            type: String
        },

        // Per-channel outcome (Module 6). One entry per channel attempted, so
        // "why did this not arrive?" is answerable from the row rather than
        // from server logs that may already have rotated.
        deliveryReport: {
            type: [
                {
                    channel: String,
                    ok: Boolean,
                    skipped: Boolean,
                    reason: String,
                    _id: false
                }
            ],
            default: []
        },

        readAt: {
            type: Date,
            default: null
        }
    },

    {
        timestamps: true
    }
);

// ==========================================
// Indexes
// ==========================================
//
// Both feed queries are "everything for this owner, newest first", and the
// unread badge is the same filter plus status. Without these every inbox open
// is a full collection scan.

notificationSchema.index({ userId: 1, audience: 1, createdAt: -1 });
notificationSchema.index({ guardianId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, status: 1 });

// Housekeeping: notifications are an operational feed, not an audit log, and an
// SOS is already recorded permanently on the Journey document (hadEmergency).
// Mongo drops rows 90 days after creation so the collection cannot grow without
// bound. Adjust NOTIFICATION_TTL_DAYS if a longer record is needed.
const TTL_DAYS = Number(process.env.NOTIFICATION_TTL_DAYS) || 90;

notificationSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: TTL_DAYS * 24 * 60 * 60 }
);

// ==========================================
// Serializer
// ==========================================
//
// The client shape. `data` is a Map on the document and a plain object on a
// .lean() result, so both are handled.

notificationSchema.statics.toClient = (notification) => {

    if (!notification) return null;

    const raw = notification.data;

    const data = raw instanceof Map
        ? Object.fromEntries(raw)
        : (raw && typeof raw === "object" ? { ...raw } : {});

    return {
        _id: String(notification._id),
        userId: notification.userId ? String(notification.userId) : null,
        guardianId: notification.guardianId ? String(notification.guardianId) : null,
        journeyId: notification.journeyId ? String(notification.journeyId) : null,
        audience: notification.audience,
        title: notification.title,
        message: notification.message,
        type: notification.type,
        category: notification.category,
        severity: notification.severity,
        status: notification.status,
        actions: (notification.actions || []).map((action) => ({
            action: action.action,
            label: action.label,
            style: action.style
        })),
        data,
        createdAt: notification.createdAt,
        readAt: notification.readAt || null
    };
};

module.exports = mongoose.model("Notification", notificationSchema);
