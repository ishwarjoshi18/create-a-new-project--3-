// Incident reporting and the community safety map.
//
// Owns every read and write of the Incident collection. The controller handles
// HTTP and ownership; this handles the domain — geospatial queries, voting
// rules and the aggregation behind the map's category filter.

const Incident = require("../models/Incident");

const ApiError = require("../utils/ApiError");

const {
    INCIDENT_STATUS,
    MODERATION_HIDDEN_STATUSES,
    DEFAULT_RADIUS_METERS,
    MAX_RADIUS_METERS,
    MAX_MAP_RESULTS,
    MAP_FRESHNESS_DAYS,
    MAX_COMMENT_LENGTH,
    CATEGORY_META
} = require("../constants/incident");

// Reports a moderator has suppressed, or hidden, must never reach the public
// map. Applied as one clause to every public query so a new query cannot
// forget half of it.
const PUBLIC_VISIBILITY = {
    hidden: { $ne: true },
    moderationStatus: { $nin: MODERATION_HIDDEN_STATUSES }
};

// ==========================================
// Create
// ==========================================

const createIncident = async ({
    reportedBy,
    journeyId = null,
    category,
    description = "",
    latitude,
    longitude,
    address = "",
    attachments = [],
    // Media ids, already verified as belonging to the reporter by the caller.
    media = [],
    anonymous = false,
    occurredAt = new Date()
}) => {

    const incident = await Incident.create({
        reportedBy,
        journeyId,
        category,
        description,
        // GeoJSON order: [longitude, latitude]. See models/Incident.js.
        location: { type: "Point", coordinates: [longitude, latitude] },
        address,
        attachments,
        media,
        anonymous,
        occurredAt,
        status: INCIDENT_STATUS.REPORTED
    });

    // Populated before returning so the response carries the gallery the
    // client just uploaded, rather than a list of ids it would have to resolve.
    return incident.populate("media");
};

// ==========================================
// Comments (Module 4)
// ==========================================

const addComment = async (incidentId, { userId, userName, body, anonymous = false }) => {

    const text = String(body || "").trim();

    if (!text) {
        throw ApiError.badRequest("A comment can't be empty");
    }

    if (text.length > MAX_COMMENT_LENGTH) {
        throw ApiError.badRequest(`Comments are limited to ${MAX_COMMENT_LENGTH} characters`);
    }

    const incident = await Incident.findById(incidentId);

    if (!incident) {
        throw ApiError.notFound("Incident not found");
    }

    // A report a moderator has suppressed is not a discussion thread.
    if (incident.hidden || MODERATION_HIDDEN_STATUSES.includes(incident.moderationStatus)) {
        throw ApiError.forbidden("This report is no longer accepting comments");
    }

    incident.addComment({ author: userId, authorName: userName, anonymous, body: text });

    await incident.save();

    return incident.populate("media");
};

const deleteOwnComment = async (incidentId, commentId, userId) => {

    const incident = await Incident.findById(incidentId);

    if (!incident) throw ApiError.notFound("Incident not found");

    const comment = incident.comments.id(commentId);

    if (!comment) throw ApiError.notFound("Comment not found");

    if (String(comment.author) !== String(userId)) {
        // Same 404 as "not found", so authorship cannot be probed.
        throw ApiError.notFound("Comment not found");
    }

    comment.deleteOne();

    await incident.save();

    return incident.populate("media");
};

// ==========================================
// Community map
// ==========================================
//
// "What has been reported around here." Deliberately NOT scoped to the caller:
// the whole point is to surface what other people have reported. Anonymity is
// enforced by the serializer, which never emits an anonymous report's author.

const findNearby = async ({
    latitude,
    longitude,
    radiusMeters = DEFAULT_RADIUS_METERS,
    categories = [],
    statuses = [],
    days = MAP_FRESHNESS_DAYS,
    limit = MAX_MAP_RESULTS,
    viewerId = null
}) => {

    const radius = Math.min(Math.max(radiusMeters, 100), MAX_RADIUS_METERS);

    const filter = {
        occurredAt: { $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) },
        ...PUBLIC_VISIBILITY
    };

    if (categories.length) filter.category = { $in: categories };

    // Resolved reports are hidden by default: the hazard is gone, and leaving
    // it on the map trains people to ignore markers.
    filter.status = statuses.length
        ? { $in: statuses }
        : { $ne: INCIDENT_STATUS.RESOLVED };

    // $near sorts by distance ascending, which is exactly the order a map
    // wants when the result set is capped.
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        filter.location = {
            $near: {
                $geometry: { type: "Point", coordinates: [longitude, latitude] },
                $maxDistance: radius
            }
        };
    }

    const rows = await Incident.find(filter)
        .limit(Math.min(limit, MAX_MAP_RESULTS))
        // No .sort() when $near is in play: it already sorts by distance, and
        // adding a sort would discard that ordering and force an in-memory pass.
        .populate("media")
        .lean();

    return rows.map((row) => Incident.toClient(row, viewerId));
};

// ==========================================
// Category breakdown
// ==========================================
//
// Powers the filter chips' counts, computed over the same window the map
// query uses so a chip never claims more markers than the map shows.

const countByCategory = async ({ days = MAP_FRESHNESS_DAYS } = {}) => {

    const rows = await Incident.aggregate([
        {
            $match: {
                occurredAt: { $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) },
                status: { $ne: INCIDENT_STATUS.RESOLVED },
                ...PUBLIC_VISIBILITY
            }
        },
        { $group: { _id: "$category", count: { $sum: 1 } } }
    ]);

    const counts = Object.keys(CATEGORY_META).reduce((out, key) => {
        out[key] = 0;
        return out;
    }, {});

    for (const row of rows) {
        if (row._id in counts) counts[row._id] = row.count;
    }

    return counts;
};

// ==========================================
// Reading
// ==========================================

const listForUser = async (userId, { limit = 50, skip = 0 } = {}) => {

    const rows = await Incident.find({ reportedBy: userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("media")
        .lean();

    return rows.map((row) => Incident.toClient(row, userId));
};

const listForJourney = async (journeyId, viewerId = null) => {

    const rows = await Incident.find({ journeyId })
        .sort({ occurredAt: 1 })
        .populate("media")
        .lean();

    return rows.map((row) => Incident.toClient(row, viewerId));
};

// ==========================================
// Voting
// ==========================================
//
// One vote per user per report, and confirming clears a previous dispute (and
// vice versa) rather than counting both — a person who changes their mind
// should not inflate the totals on both sides.

const vote = async (incidentId, userId, kind) => {

    const incident = await Incident.findById(incidentId);

    if (!incident) {
        throw ApiError.notFound("Incident not found");
    }

    // Voting on your own report would let one person manufacture a
    // "confirmed" marker on their own.
    if (String(incident.reportedBy) === String(userId)) {
        throw ApiError.badRequest("You can't vote on your own report");
    }

    const id = String(userId);

    const confirmed = incident.confirmedBy.map(String);
    const disputed = incident.disputedBy.map(String);

    if (kind === "confirm") {
        if (confirmed.includes(id)) {
            throw ApiError.badRequest("You've already confirmed this report");
        }
        incident.confirmedBy.push(userId);
        incident.disputedBy = incident.disputedBy.filter((v) => String(v) !== id);
    } else {
        if (disputed.includes(id)) {
            throw ApiError.badRequest("You've already disputed this report");
        }
        incident.disputedBy.push(userId);
        incident.confirmedBy = incident.confirmedBy.filter((v) => String(v) !== id);
    }

    incident.refreshStatus();

    await incident.save();

    return incident;
};

// ==========================================
// Owner actions
// ==========================================

const findOwned = async (incidentId, userId) => {

    const incident = await Incident.findOne({ _id: incidentId, reportedBy: userId });

    // Same 404 for "does not exist" and "not yours", so ownership cannot be
    // probed from outside.
    if (!incident) {
        throw ApiError.notFound("Incident not found");
    }

    return incident;
};

const resolveIncident = async (incidentId, userId) => {

    const incident = await findOwned(incidentId, userId);

    incident.status = INCIDENT_STATUS.RESOLVED;

    await incident.save();

    return incident;
};

const deleteIncident = async (incidentId, userId) => {

    const incident = await findOwned(incidentId, userId);

    await Incident.deleteOne({ _id: incident._id });

    return incident;
};

module.exports = {
    createIncident,
    findNearby,
    countByCategory,
    listForUser,
    listForJourney,
    vote,
    addComment,
    deleteOwnComment,
    resolveIncident,
    deleteIncident,
    PUBLIC_VISIBILITY
};
