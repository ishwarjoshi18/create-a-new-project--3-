const mongoose = require("mongoose");

const { NOTIFICATION_AUDIENCE_VALUES } = require("../constants/notification");

// ==========================================
// FCM Device Token
// ==========================================
//
// Its own collection rather than an array on User/Guardian, because a token is
// per DEVICE, not per account: one person may have a phone, a tablet and a
// desktop browser, each with its own token, each expiring independently. FCM
// also rotates tokens and reassigns them between accounts on a shared device,
// which an embedded array handles badly.
//
// The token itself is the natural key — that is what makes re-registering the
// same device an idempotent upsert instead of a duplicate row.

const deviceTokenSchema = new mongoose.Schema(
    {
        token: {
            type: String,
            required: true,
            unique: true,
            index: true
        },

        // Which side of the app this device is signed in as. A shared device
        // can hold both a user token and a guardian token.
        audience: {
            type: String,
            enum: NOTIFICATION_AUDIENCE_VALUES,
            required: true
        },

        // Exactly one of these is set, matching `audience`.
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true
        },

        guardianId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Guardian",
            default: null,
            index: true
        },

        platform: {
            type: String,
            enum: ["web", "android", "ios", "unknown"],
            default: "web"
        },

        // Diagnostic only — helps identify which device stopped receiving.
        userAgent: {
            type: String,
            default: ""
        },

        // Refreshed on every registration. The scheduler prunes tokens that
        // FCM reports as unregistered, but a stale-token sweep can also use
        // this if a device simply stops checking in.
        lastSeenAt: {
            type: Date,
            default: Date.now
        }
    },

    {
        timestamps: true
    }
);

module.exports = mongoose.model("DeviceToken", deviceTokenSchema);
