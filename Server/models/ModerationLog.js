const mongoose = require("mongoose");

const {
    MODERATION_ACTION_VALUES,
    MODERATION_STATUS_VALUES
} = require("../constants/incident");

// ==========================================
// Moderation Audit Log
// ==========================================
//
// Append-only. Every moderation action writes one entry, without exception.
//
// This is not a convenience feature. Moderation on a safety product means one
// person deciding that a woman's report of harassment will or will not be
// shown to others. That decision must be attributable, reversible and
// reviewable — which requires knowing who acted, when, on what, what the state
// was before, and why. A log that can be edited or that only records the
// current state answers none of those questions.
//
// Rows are therefore never updated and never deleted, including when the
// incident they refer to is deleted: `incidentSnapshot` preserves enough of
// the report to make the entry meaningful afterwards. A deletion is exactly
// the action most likely to need review later.

const moderationLogSchema = new mongoose.Schema(
    {
        // Kept even after the incident is deleted, so the trail is not
        // orphaned. No ref-integrity guarantee is implied.
        incidentId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            index: true
        },

        moderator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        // Denormalised: a moderator's account may later be renamed or removed,
        // and the log must still say who acted.
        moderatorName: {
            type: String,
            default: ""
        },

        action: {
            type: String,
            enum: MODERATION_ACTION_VALUES,
            required: true,
            index: true
        },

        // State transition. `from` makes an action reviewable in isolation —
        // "rejected" alone does not tell you whether a verified report was
        // overturned.
        fromStatus: {
            type: String,
            enum: [...MODERATION_STATUS_VALUES, ""],
            default: ""
        },

        toStatus: {
            type: String,
            enum: [...MODERATION_STATUS_VALUES, ""],
            default: ""
        },

        // The moderator's stated justification. Required by the validator for
        // the destructive actions; optional for approve/restore.
        reason: {
            type: String,
            default: "",
            maxlength: 500
        },

        // Enough of the report to make this entry readable after the incident
        // is gone. Deliberately minimal — it is an audit aid, not a backup, and
        // it must not become a second copy of user content that outlives the
        // deletion a user asked for.
        incidentSnapshot: {
            category: { type: String, default: "" },
            address: { type: String, default: "" },
            reportedBy: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                default: null
            },
            occurredAt: { type: Date, default: null }
        },

        // Set when the action targeted a comment rather than the report.
        commentId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null
        },

        // Recorded for accountability on a privileged action.
        ip: {
            type: String,
            default: ""
        }
    },

    {
        timestamps: true
    }
);

// The two ways the log is read: one incident's history, and one moderator's
// activity.
moderationLogSchema.index({ incidentId: 1, createdAt: -1 });
moderationLogSchema.index({ moderator: 1, createdAt: -1 });

// Deliberately NO TTL index, unlike Notification. An audit log that expires is
// not an audit log.

moderationLogSchema.statics.toClient = (entry) => {

    if (!entry) return null;

    return {
        _id: String(entry._id),
        incidentId: String(entry.incidentId),
        moderator: entry.moderator ? String(entry.moderator) : null,
        moderatorName: entry.moderatorName || "",
        action: entry.action,
        fromStatus: entry.fromStatus || "",
        toStatus: entry.toStatus || "",
        reason: entry.reason || "",
        commentId: entry.commentId ? String(entry.commentId) : null,
        incidentSnapshot: entry.incidentSnapshot
            ? {
                category: entry.incidentSnapshot.category || "",
                address: entry.incidentSnapshot.address || "",
                occurredAt: entry.incidentSnapshot.occurredAt || null
            }
            : null,
        createdAt: entry.createdAt
    };
};

module.exports = mongoose.model("ModerationLog", moderationLogSchema);
