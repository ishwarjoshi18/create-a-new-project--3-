const Incident = require("../models/Incident");
const Journey = require("../models/Journey");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const incidentService = require("../services/incidentService");
const timelineService = require("../services/timelineService");
const mediaService = require("../services/mediaService");
const User = require("../models/User");

const { CATEGORY_META, INCIDENT_STATUS } = require("../constants/incident");

const {
    validateCreateIncident,
    validateMapQuery,
    validateIncidentId,
    validateVote,
    validateComment
} = require("../validators/incidentValidator");

// ==========================================
// POST /api/incidents
// ==========================================
//
// The reporter is always taken from the token, never from the body — that is
// what makes the anonymity flag meaningful rather than a way to post as
// somebody else.

const createIncident = asyncHandler(async (req, res) => {

    const payload = validateCreateIncident(req.body);

    // A journeyId is only accepted if the caller actually owns that journey.
    // Without this check a report could be attached to a stranger's journey and
    // would then appear in their summary and their exported report.
    if (payload.journeyId) {

        const owns = await Journey.exists({
            _id: payload.journeyId,
            userId: req.user.id
        });

        if (!owns) {
            throw ApiError.forbidden("That journey doesn't belong to you");
        }
    }

    // Verifies in one query that every attachment exists AND belongs to the
    // caller. Without this a report could carry somebody else's photographs —
    // which on a harassment report is a serious privacy failure, not a cosmetic
    // one.
    if (payload.media.length) {
        await mediaService.resolveOwnedMedia(payload.media, req.user.id);
    }

    const incident = await incidentService.createIncident({
        ...payload,
        reportedBy: req.user.id
    });

    // Reporting during a journey puts it on that journey's timeline. Never
    // allowed to fail the report itself.
    if (payload.journeyId) {
        await timelineService.recordIncidentReported(
            payload.journeyId,
            req.user.id,
            {
                sheildId: req.user.sheildId,
                category: CATEGORY_META[payload.category]?.label || payload.category,
                address: payload.address
            }
        );
    }

    return sendSuccess(res, {
        status: 201,
        message: "Incident Reported Successfully",
        data: { incident: Incident.toClient(incident, req.user.id) }
    });
});

// ==========================================
// GET /api/incidents/map
// ==========================================
//
// The community map. Returns everyone's reports, not just the caller's —
// anonymity is enforced by the serializer.

const getMapIncidents = asyncHandler(async (req, res) => {

    const query = validateMapQuery(req.query);

    const [incidents, counts] = await Promise.all([
        incidentService.findNearby({ ...query, viewerId: req.user.id }),
        incidentService.countByCategory({ days: query.days })
    ]);

    return sendSuccess(res, {
        data: {
            total: incidents.length,
            counts,
            // Echoed back so the client can show "within 5 km" without
            // re-deriving what the server actually applied.
            radiusMeters: query.radiusMeters,
            days: query.days,
            incidents
        }
    });
});

// ==========================================
// GET /api/incidents/mine
// ==========================================

const getMyIncidents = asyncHandler(async (req, res) => {

    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const skip = Math.max(Number(req.query.skip) || 0, 0);

    const incidents = await incidentService.listForUser(req.user.id, { limit, skip });

    return sendSuccess(res, {
        data: {
            total: incidents.length,
            incidents
        }
    });
});

// ==========================================
// GET /api/incidents/journey/:id
// ==========================================

const getJourneyIncidents = asyncHandler(async (req, res) => {

    const { id } = validateIncidentId(req.params);

    const owns = await Journey.exists({ _id: id, userId: req.user.id });

    if (!owns) {
        throw ApiError.notFound("Journey not found");
    }

    const incidents = await incidentService.listForJourney(id, req.user.id);

    return sendSuccess(res, {
        data: { total: incidents.length, incidents }
    });
});

// ==========================================
// PUT /api/incidents/:id/vote
// ==========================================

const voteIncident = asyncHandler(async (req, res) => {

    const { id } = validateIncidentId(req.params);
    const { kind } = validateVote(req.body);

    const incident = await incidentService.vote(id, req.user.id, kind);

    return sendSuccess(res, {
        message: kind === "confirm" ? "Report Confirmed" : "Report Disputed",
        data: { incident: Incident.toClient(incident, req.user.id) }
    });
});

// ==========================================
// POST /api/incidents/:id/comments
// ==========================================
//
// Community verification, Module 4. A comment is context a vote cannot carry —
// "the lights are back on", "this was two streets further north".

const addComment = asyncHandler(async (req, res) => {

    const { id } = validateIncidentId(req.params);
    const { body, anonymous } = validateComment(req.body);

    // The display name is denormalised onto the comment, so it is read once
    // here rather than populated on every thread render.
    const user = await User.findById(req.user.id).select("fullName").lean();

    const incident = await incidentService.addComment(id, {
        userId: req.user.id,
        userName: user?.fullName || "",
        body,
        anonymous
    });

    return sendSuccess(res, {
        status: 201,
        message: "Comment Added",
        data: { incident: Incident.toClient(incident, req.user.id) }
    });
});

// ==========================================
// DELETE /api/incidents/:id/comments/:commentId
// ==========================================

const deleteComment = asyncHandler(async (req, res) => {

    const { id } = validateIncidentId(req.params);

    const incident = await incidentService.deleteOwnComment(
        id,
        req.params.commentId,
        req.user.id,
    );

    return sendSuccess(res, {
        message: "Comment Deleted",
        data: { incident: Incident.toClient(incident, req.user.id) }
    });
});

// ==========================================
// PUT /api/incidents/:id/resolve
// ==========================================

const resolveIncident = asyncHandler(async (req, res) => {

    const { id } = validateIncidentId(req.params);

    const incident = await incidentService.resolveIncident(id, req.user.id);

    return sendSuccess(res, {
        message: "Incident Marked As Resolved",
        data: { incident: Incident.toClient(incident, req.user.id) }
    });
});

// ==========================================
// DELETE /api/incidents/:id
// ==========================================

const deleteIncident = asyncHandler(async (req, res) => {

    const { id } = validateIncidentId(req.params);

    const incident = await incidentService.deleteIncident(id, req.user.id);

    return sendSuccess(res, {
        message: "Incident Deleted",
        data: { incidentId: String(incident._id) }
    });
});

// ==========================================
// GET /api/incidents/categories
// ==========================================
//
// Category metadata (label, icon, colour) served from the backend so the map
// legend, the report form and an exported PDF cannot drift apart.

const getCategories = asyncHandler(async (req, res) =>
    sendSuccess(res, {
        data: {
            categories: Object.entries(CATEGORY_META).map(([value, meta]) => ({
                value,
                ...meta
            })),
            statuses: Object.values(INCIDENT_STATUS)
        }
    })
);

module.exports = {
    createIncident,
    getMapIncidents,
    getMyIncidents,
    getJourneyIncidents,
    voteIncident,
    addComment,
    deleteComment,
    resolveIncident,
    deleteIncident,
    getCategories
};
