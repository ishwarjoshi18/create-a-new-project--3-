const Incident = require("../models/Incident");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const moderationService = require("../services/moderationService");
const adminAnalyticsService = require("../services/adminAnalyticsService");

const { isObjectId, normalizeText } = require("../validators/rules");

const {
    MODERATION_ACTION_VALUES,
    MODERATION_STATUS_VALUES,
    MODERATION_STATUS_META,
    VERIFICATION_SCORE_META,
    INCIDENT_CATEGORY_VALUES
} = require("../constants/incident");

// Every handler here is already behind authMiddleware + adminMiddleware, so
// req.admin is guaranteed present.

// ==========================================
// GET /api/admin/moderation/queue
// ==========================================

const getQueue = asyncHandler(async (req, res) => {

    const status = MODERATION_STATUS_VALUES.includes(req.query.status)
        ? req.query.status
        : undefined;

    const category = INCIDENT_CATEGORY_VALUES.includes(req.query.category)
        ? req.query.category
        : undefined;

    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const skip = Math.max(Number(req.query.skip) || 0, 0);

    const { rows, total, counts } = await moderationService.listQueue({
        status,
        category,
        limit,
        skip
    });

    return sendSuccess(res, {
        data: {
            total,
            counts,
            // isAdmin widens the serialiser to include the moderation note and
            // hidden comments. Anonymity is still enforced — an anonymous
            // report never reveals its author, not even here.
            incidents: rows.map((row) => Incident.toClient(row, req.user.id, { isAdmin: true }))
        }
    });
});

// ==========================================
// POST /api/admin/moderation/:id/action
// ==========================================

const applyAction = asyncHandler(async (req, res) => {

    if (!isObjectId(req.params.id)) {
        throw ApiError.badRequest("Invalid incident ID");
    }

    const action = normalizeText(req.body?.action);

    if (!MODERATION_ACTION_VALUES.includes(action)) {
        throw ApiError.badRequest(
            "Unknown moderation action",
            [`action must be one of: ${MODERATION_ACTION_VALUES.join(", ")}`],
        );
    }

    const duplicateOf = req.body?.duplicateOf;

    if (duplicateOf && !isObjectId(duplicateOf)) {
        throw ApiError.badRequest("Invalid duplicate target ID");
    }

    const result = await moderationService.applyAction({
        incidentId: req.params.id,
        action,
        reason: normalizeText(req.body?.reason),
        duplicateOf: duplicateOf || null,
        moderator: req.admin,
        // Recorded on the audit entry: a privileged action should be traceable
        // to a place as well as an account.
        ip: req.ip || ""
    });

    if (result.deleted) {
        return sendSuccess(res, {
            message: "Incident Deleted",
            data: { deleted: true, log: result.log }
        });
    }

    return sendSuccess(res, {
        message: "Moderation Action Applied",
        data: {
            incident: Incident.toClient(result.incident, req.user.id, { isAdmin: true }),
            log: result.log
        }
    });
});

// ==========================================
// PUT /api/admin/moderation/:id/comment/:commentId
// ==========================================

const moderateComment = asyncHandler(async (req, res) => {

    if (!isObjectId(req.params.id) || !isObjectId(req.params.commentId)) {
        throw ApiError.badRequest("Invalid ID");
    }

    const result = await moderationService.setCommentHidden({
        incidentId: req.params.id,
        commentId: req.params.commentId,
        hidden: req.body?.hidden !== false,
        reason: normalizeText(req.body?.reason),
        moderator: req.admin,
        ip: req.ip || ""
    });

    return sendSuccess(res, {
        message: req.body?.hidden === false ? "Comment Restored" : "Comment Hidden",
        data: {
            incident: Incident.toClient(result.incident, req.user.id, { isAdmin: true }),
            log: result.log
        }
    });
});

// ==========================================
// GET /api/admin/moderation/:id/log
// ==========================================

const getIncidentLog = asyncHandler(async (req, res) => {

    if (!isObjectId(req.params.id)) {
        throw ApiError.badRequest("Invalid incident ID");
    }

    const log = await moderationService.getIncidentLog(req.params.id);

    return sendSuccess(res, { data: { total: log.length, log } });
});

// ==========================================
// GET /api/admin/moderation/log
// ==========================================

const getRecentLog = asyncHandler(async (req, res) => {

    const log = await moderationService.getRecentLog({
        limit: Number(req.query.limit) || 100,
        moderator: isObjectId(req.query.moderator) ? req.query.moderator : undefined
    });

    return sendSuccess(res, { data: { total: log.length, log } });
});

// ==========================================
// GET /api/admin/analytics
// ==========================================

const getAnalytics = asyncHandler(async (req, res) => {

    const granularity = ["daily", "weekly", "monthly"].includes(req.query.granularity)
        ? req.query.granularity
        : "daily";

    const daysRaw = Number(req.query.days);
    const days = Number.isFinite(daysRaw) && daysRaw > 0
        ? Math.min(Math.trunc(daysRaw), 365)
        : 30;

    const dashboard = await adminAnalyticsService.getDashboard({ granularity, days });

    return sendSuccess(res, { data: { analytics: dashboard } });
});

// ==========================================
// GET /api/admin/meta
// ==========================================
//
// Labels and tones for the moderation UI, served from the backend so the
// dashboard, the map badge and any future client agree without duplicating the
// table.

const getMeta = asyncHandler(async (req, res) =>
    sendSuccess(res, {
        data: {
            moderationStatuses: Object.entries(MODERATION_STATUS_META).map(
                ([value, meta]) => ({ value, ...meta }),
            ),
            verificationScores: Object.entries(VERIFICATION_SCORE_META).map(
                ([value, meta]) => ({ value, ...meta }),
            ),
            actions: MODERATION_ACTION_VALUES,
            reasonRequired: moderationService.REASON_REQUIRED,
            admin: { id: req.admin.id, name: req.admin.name }
        }
    })
);

module.exports = {
    getQueue,
    applyAction,
    moderateComment,
    getIncidentLog,
    getRecentLog,
    getAnalytics,
    getMeta
};
