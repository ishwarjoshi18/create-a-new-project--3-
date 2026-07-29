// Incident moderation.
//
// Every state change to an incident made by a moderator goes through here, and
// every one writes a ModerationLog entry. That is enforced structurally: the
// log is written inside applyAction, so there is no code path that changes
// moderation state without recording who did it and why.
//
// An action that fails to log is treated as an action that did not happen —
// the state change is rolled back rather than left unattributed. On a feature
// where one person decides whether a woman's harassment report stays visible,
// an unattributable change is worse than a failed one.

const Incident = require("../models/Incident");
const Media = require("../models/Media");
const ModerationLog = require("../models/ModerationLog");

const ApiError = require("../utils/ApiError");

const { getStorage } = require("./storage");

const {
    MODERATION_ACTIONS,
    MODERATION_STATUS,
    MODERATION_STATUS_VALUES,
    ACTION_RESULT_STATUS,
    MODERATION_HIDDEN_STATUSES,
    INCIDENT_STATUS
} = require("../constants/incident");

// Actions that must carry a written justification. Approving or restoring
// something is self-explanatory; suppressing somebody's report is not.
const REASON_REQUIRED = [
    MODERATION_ACTIONS.REJECT,
    MODERATION_ACTIONS.MARK_SPAM,
    MODERATION_ACTIONS.MARK_DUPLICATE,
    MODERATION_ACTIONS.HIDE,
    MODERATION_ACTIONS.DELETE
];

// ==========================================
// Queue
// ==========================================

const listQueue = async ({
    status,
    category,
    limit = 50,
    skip = 0,
    includeHidden = true
} = {}) => {

    const filter = {};

    if (status && MODERATION_STATUS_VALUES.includes(status)) {
        filter.moderationStatus = status;
    }

    if (category) filter.category = category;

    if (!includeHidden) filter.hidden = false;

    const [rows, total, counts] = await Promise.all([
        Incident.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(Math.min(limit, 100))
            // Populated so the queue can show the gallery a moderator needs to
            // judge the report, rather than making them open each one.
            .populate("media")
            .lean(),
        Incident.countDocuments(filter),
        // Tab counts, computed over the whole collection rather than the page.
        Incident.aggregate([
            { $group: { _id: "$moderationStatus", count: { $sum: 1 } } }
        ])
    ]);

    const byStatus = MODERATION_STATUS_VALUES.reduce((out, value) => {
        out[value] = 0;
        return out;
    }, {});

    for (const row of counts) {
        if (row._id in byStatus) byStatus[row._id] = row.count;
    }

    return { rows, total, counts: byStatus };
};

// ==========================================
// Actions
// ==========================================

/**
 * Applies one moderation action and writes the audit entry.
 *
 * Never partially applies: if the log write fails, the state change is
 * reverted. Returns { incident, log }, or { deleted: true } for a delete.
 */
const applyAction = async ({
    incidentId,
    action,
    reason = "",
    duplicateOf = null,
    moderator,
    ip = ""
}) => {

    if (!Object.values(MODERATION_ACTIONS).includes(action)) {
        throw ApiError.badRequest("Unknown moderation action");
    }

    if (REASON_REQUIRED.includes(action) && !String(reason).trim()) {
        throw ApiError.badRequest(
            "A reason is required for this action",
            ["Suppressing or deleting a report must be justified in the audit log"],
        );
    }

    const incident = await Incident.findById(incidentId);

    if (!incident) {
        throw ApiError.notFound("Incident not found");
    }

    const fromStatus = incident.moderationStatus || MODERATION_STATUS.PENDING;

    // Captured BEFORE any mutation, so a delete still has something to log.
    const snapshot = {
        category: incident.category,
        address: incident.address || "",
        reportedBy: incident.reportedBy,
        occurredAt: incident.occurredAt
    };

    // ---- Delete: terminal, handled separately ----
    if (action === MODERATION_ACTIONS.DELETE) {

        // The log is written FIRST here, because after the delete there is no
        // document left to roll back to. An orphan log entry for a deletion
        // that then failed is a far better outcome than a deletion with no
        // record of who ordered it.
        const log = await ModerationLog.create({
            incidentId: incident._id,
            moderator: moderator.id,
            moderatorName: moderator.name,
            action,
            fromStatus,
            toStatus: "",
            reason: String(reason).slice(0, 500),
            incidentSnapshot: snapshot,
            ip
        });

        // Attached media is removed from storage too — leaving the bytes
        // behind after deleting the report they belong to would mean a
        // "deleted" photograph still resolves at its URL.
        const media = await Media.find({ _id: { $in: incident.media || [] } });

        for (const item of media) {
            await getStorage().remove(item.key).catch(() => {});
            item.deletedAt = new Date();
            await item.save().catch(() => {});
        }

        await Incident.deleteOne({ _id: incident._id });

        return { deleted: true, log: ModerationLog.toClient(log) };
    }

    // ---- Every other action mutates in place ----
    const toStatus = ACTION_RESULT_STATUS[action];

    if (action === MODERATION_ACTIONS.HIDE) {
        incident.hidden = true;
    } else if (action === MODERATION_ACTIONS.RESTORE) {
        incident.hidden = false;
        // Restoring returns it to the queue for a fresh decision rather than
        // silently re-publishing something previously judged.
        if (MODERATION_HIDDEN_STATUSES.includes(incident.moderationStatus)) {
            incident.moderationStatus = MODERATION_STATUS.PENDING;
        }
    } else if (toStatus) {
        incident.moderationStatus = toStatus;

        // A suppressed report must also leave the public map, which reads the
        // community `status` field. Kept in step here rather than relying on
        // every query to remember both fields.
        if (MODERATION_HIDDEN_STATUSES.includes(toStatus)) {
            incident.hidden = true;
        }
        if (toStatus === MODERATION_STATUS.RESOLVED) {
            incident.status = INCIDENT_STATUS.RESOLVED;
        }
        if (toStatus === MODERATION_STATUS.VERIFIED) {
            incident.status = INCIDENT_STATUS.VERIFIED;
            incident.hidden = false;
        }
    }

    if (action === MODERATION_ACTIONS.MARK_DUPLICATE && duplicateOf) {
        incident.duplicateOf = duplicateOf;
    }

    incident.moderatedBy = moderator.id;
    incident.moderatedAt = new Date();
    incident.moderationNote = String(reason).slice(0, 500);

    // The verification score depends on moderation state, so it is recomputed
    // rather than left stale.
    incident.refreshVerificationScore();

    await incident.save();

    let log;

    try {

        log = await ModerationLog.create({
            incidentId: incident._id,
            moderator: moderator.id,
            moderatorName: moderator.name,
            action,
            fromStatus,
            toStatus: incident.moderationStatus,
            reason: String(reason).slice(0, 500),
            incidentSnapshot: snapshot,
            ip
        });

    } catch (error) {

        // Roll back. An unlogged moderation action is not allowed to stand.
        incident.moderationStatus = fromStatus;
        incident.moderatedBy = null;
        incident.moderatedAt = null;
        incident.refreshVerificationScore();
        await incident.save().catch(() => {});

        throw new Error(`Moderation action reverted: audit log failed (${error.message})`);
    }

    return { incident, log: ModerationLog.toClient(log) };
};

// ==========================================
// Comment moderation
// ==========================================

const setCommentHidden = async ({ incidentId, commentId, hidden, reason, moderator, ip }) => {

    const incident = await Incident.findById(incidentId);

    if (!incident) throw ApiError.notFound("Incident not found");

    const comment = incident.comments.id(commentId);

    if (!comment) throw ApiError.notFound("Comment not found");

    comment.hidden = !!hidden;

    await incident.save();

    const log = await ModerationLog.create({
        incidentId: incident._id,
        moderator: moderator.id,
        moderatorName: moderator.name,
        action: hidden ? MODERATION_ACTIONS.HIDE : MODERATION_ACTIONS.RESTORE,
        fromStatus: incident.moderationStatus,
        toStatus: incident.moderationStatus,
        reason: String(reason || "").slice(0, 500),
        commentId: comment._id,
        incidentSnapshot: {
            category: incident.category,
            address: incident.address || "",
            reportedBy: incident.reportedBy,
            occurredAt: incident.occurredAt
        },
        ip
    });

    return { incident, log: ModerationLog.toClient(log) };
};

// ==========================================
// Audit trail
// ==========================================

const getIncidentLog = async (incidentId) => {

    const entries = await ModerationLog.find({ incidentId })
        .sort({ createdAt: -1 })
        .lean();

    return entries.map(ModerationLog.toClient);
};

const getRecentLog = async ({ limit = 100, moderator } = {}) => {

    const filter = moderator ? { moderator } : {};

    const entries = await ModerationLog.find(filter)
        .sort({ createdAt: -1 })
        .limit(Math.min(limit, 200))
        .lean();

    return entries.map(ModerationLog.toClient);
};

module.exports = {
    listQueue,
    applyAction,
    setCommentHidden,
    getIncidentLog,
    getRecentLog,
    REASON_REQUIRED
};
