const Journey = require("../models/Journey");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");
const { ROLES } = require("../utils/token");

const Guardian = require("../models/Guardian");

const timelineService = require("../services/timelineService");
const journeySummaryService = require("../services/journeySummaryService");

const {
    isObjectId,
    normalizeText
} = require("../validators/rules");

const {
    CLIENT_REPORTABLE_EVENTS,
    EVENT_META,
    TIMELINE_SEVERITY_VALUES
} = require("../constants/timeline");

// ==========================================
// Access
// ==========================================
//
// A journey's timeline is readable by its owner AND by that owner's guardians
// — the whole point of the guardian portal is to watch a journey unfold. Both
// paths resolve to the journey document, so neither can read one they are not
// connected to.

const resolveReadableJourney = async (journeyId, req) => {

    if (!isObjectId(journeyId)) {
        throw ApiError.badRequest("Invalid journey ID");
    }

    const journey = await Journey.findById(journeyId)
        .select("_id userId status")
        .lean();

    if (!journey) {
        throw ApiError.notFound("Journey not found");
    }

    if (req.user?.role === ROLES.GUARDIAN) {

        // The guardian must be linked to the journey's owner. Checked against
        // the Guardian document rather than the token, because the token
        // carries no user link.
        const guardian = await Guardian.findOne({ guardianId: req.user.guardianId })
            .select("linkedUser")
            .lean();

        if (!guardian || String(guardian.linkedUser) !== String(journey.userId)) {
            throw ApiError.forbidden("You can only view journeys you protect");
        }

        return journey;
    }

    if (String(journey.userId) !== String(req.user.id)) {
        throw ApiError.forbidden("This journey doesn't belong to you");
    }

    return journey;
};

// ==========================================
// GET /api/journey/:id/timeline
// ==========================================

const getTimeline = asyncHandler(async (req, res) => {

    const journey = await resolveReadableJourney(req.params.id, req);

    const timeline = await timelineService.getTimeline(journey._id);

    return sendSuccess(res, {
        data: {
            journeyId: String(journey._id),
            total: timeline.length,
            timeline
        }
    });
});

// ==========================================
// POST /api/journey/:id/timeline
// ==========================================
//
// Client-observed events only — a GPS deviation, a passed checkpoint, a
// locally computed risk change. The whitelist is the security boundary: a
// client cannot post "sos-triggered" or "guardian-acknowledged" and fabricate
// an emergency record that the summary and the exported report would then
// present as fact.

const addTimelineEvent = asyncHandler(async (req, res) => {

    if (req.user?.role === ROLES.GUARDIAN) {
        throw ApiError.forbidden("Guardians cannot write to a journey timeline");
    }

    const journey = await resolveReadableJourney(req.params.id, req);

    // A finished journey's timeline is a record, not a live log.
    if (journey.status === "Completed" || journey.status === "Cancelled") {
        throw ApiError.badRequest("This journey has already finished");
    }

    const type = normalizeText(req.body?.type);

    if (!CLIENT_REPORTABLE_EVENTS.includes(type)) {
        throw ApiError.badRequest(
            "That event type can't be reported by a client",
            [`type must be one of: ${CLIENT_REPORTABLE_EVENTS.join(", ")}`]
        );
    }

    const description = normalizeText(req.body?.description).slice(0, 300);

    const severity = TIMELINE_SEVERITY_VALUES.includes(req.body?.severity)
        ? req.body.severity
        : EVENT_META[type]?.severity;

    // Coordinates are optional; a partial pair is dropped rather than stored
    // as a half-valid point.
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);

    const location =
        Number.isFinite(latitude) && Number.isFinite(longitude)
            ? {
                latitude,
                longitude,
                address: normalizeText(req.body?.address).slice(0, 240)
            }
            : null;

    const meta = {};

    if (req.body?.meta && typeof req.body.meta === "object" && !Array.isArray(req.body.meta)) {
        for (const [key, value] of Object.entries(req.body.meta).slice(0, 10)) {
            if (value === undefined || value === null) continue;
            meta[String(key).slice(0, 40)] = String(value).slice(0, 200);
        }
    }

    const event = await timelineService.record({
        journeyId: journey._id,
        userId: journey.userId,
        type,
        title: normalizeText(req.body?.title).slice(0, 120) || EVENT_META[type]?.title,
        description,
        severity,
        location,
        actor: "user",
        meta,
        sheildId: req.user.sheildId,
        // Client events fire off a GPS loop; without this a single deviation
        // becomes one row per tick.
        dedupe: true
    });

    return sendSuccess(res, {
        status: event ? 201 : 200,
        message: event ? "Timeline Event Recorded" : "Duplicate event ignored",
        data: { event }
    });
});

// ==========================================
// GET /api/journey/:id/summary
// ==========================================
//
// Journey Summary, AI insights and the exported report all read this one
// endpoint, so the three can never show different numbers.
//
// Owner-only: it carries the full incident list and the recommendations, which
// are the traveller's own review of their journey rather than something the
// guardian portal shows.

const getJourneySummary = asyncHandler(async (req, res) => {

    if (req.user?.role === ROLES.GUARDIAN) {
        throw ApiError.forbidden("Journey summaries are only available to the traveller");
    }

    if (!isObjectId(req.params.id)) {
        throw ApiError.badRequest("Invalid journey ID");
    }

    const summary = await journeySummaryService.buildJourneySummary(
        req.params.id,
        req.user.id
    );

    return sendSuccess(res, { data: { summary } });
});

module.exports = {
    getTimeline,
    addTimelineEvent,
    getJourneySummary
};
