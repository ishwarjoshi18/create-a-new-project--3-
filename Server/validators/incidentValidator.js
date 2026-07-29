const ApiError = require("../utils/ApiError");

const {
    isNonEmptyString,
    isObjectId,
    normalizeText,
    requireFields
} = require("./rules");

const {
    INCIDENT_CATEGORY_VALUES,
    INCIDENT_STATUS_VALUES,
    DESCRIPTION_MAX,
    MAX_ATTACHMENT_URL_LENGTH,
    DEFAULT_RADIUS_METERS,
    MAX_RADIUS_METERS,
    MAX_MAP_RESULTS,
    MAP_FRESHNESS_DAYS,
    MAX_COMMENT_LENGTH
} = require("../constants/incident");

const MAX_ATTACHMENTS = 4;

// Only URLs the browser can actually load, and only over TLS. A javascript:
// or data: URL here would be rendered straight into an <img>/<audio> on every
// viewer's community map, which is a stored-XSS delivery mechanism.
const SAFE_URL = /^https:\/\/[^\s]+$/i;

// ==========================================
// POST /api/incidents
// ==========================================

const validateCreateIncident = (body = {}) => {

    requireFields(body, ["category"], "Incident category is required");

    const category = normalizeText(body.category);

    if (!INCIDENT_CATEGORY_VALUES.includes(category)) {
        throw ApiError.badRequest(
            "Unknown incident category",
            [`category must be one of: ${INCIDENT_CATEGORY_VALUES.join(", ")}`]
        );
    }

    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);

    if (
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        throw ApiError.badRequest(
            "A valid location is required to report an incident",
            ["latitude and longitude must be valid coordinates"]
        );
    }

    const description = normalizeText(body.description).slice(0, DESCRIPTION_MAX);

    if (body.journeyId && !isObjectId(body.journeyId)) {
        throw ApiError.badRequest("Invalid journey ID");
    }

    // ---- attachments ----
    const attachments = Array.isArray(body.attachments)
        ? body.attachments.slice(0, MAX_ATTACHMENTS).map((entry) => {

            const kind = normalizeText(entry?.kind);
            const url = normalizeText(entry?.url);

            if (kind !== "image" && kind !== "audio") {
                throw ApiError.badRequest("Attachment kind must be 'image' or 'audio'");
            }

            if (!url || url.length > MAX_ATTACHMENT_URL_LENGTH || !SAFE_URL.test(url)) {
                throw ApiError.badRequest(
                    "Attachments must be https URLs",
                    ["Upload the file first, then send its URL"]
                );
            }

            return { kind, url };
        })
        : [];

    // ---- occurredAt ----
    // A report may be filed after the fact, but never for the future, and
    // never so far back that it pollutes the map's freshness window.
    let occurredAt = new Date();

    if (body.occurredAt) {
        const parsed = new Date(body.occurredAt);

        if (Number.isNaN(parsed.getTime())) {
            throw ApiError.badRequest("Invalid incident time");
        }

        const oldest = Date.now() - MAP_FRESHNESS_DAYS * 24 * 60 * 60 * 1000;

        if (parsed.getTime() > Date.now() + 60000) {
            throw ApiError.badRequest("An incident can't be reported in the future");
        }

        occurredAt = parsed.getTime() < oldest ? new Date(oldest) : parsed;
    }

    // ---- media ----
    // Ids of files already uploaded via /api/media/upload. Ownership is
    // verified by the controller against the caller, so a report cannot be
    // decorated with somebody else's photographs.
    const media = Array.isArray(body.media)
        ? body.media.slice(0, MAX_ATTACHMENTS).map((id) => {
            if (!isObjectId(id)) {
                throw ApiError.badRequest("Invalid attachment ID");
            }
            return String(id).trim();
        })
        : [];

    return {
        category,
        description,
        latitude,
        longitude,
        address: normalizeText(body.address).slice(0, 240),
        attachments,
        media,
        anonymous: body.anonymous === true,
        journeyId: body.journeyId || null,
        occurredAt
    };
};

// ==========================================
// POST /api/incidents/:id/comments
// ==========================================

const validateComment = (body = {}) => {

    requireFields(body, ["body"], "A comment is required");

    const text = normalizeText(body.body);

    if (!text) {
        throw ApiError.badRequest("A comment can't be empty");
    }

    if (text.length > MAX_COMMENT_LENGTH) {
        throw ApiError.badRequest(
            `Comments are limited to ${MAX_COMMENT_LENGTH} characters`,
        );
    }

    return {
        body: text.slice(0, MAX_COMMENT_LENGTH),
        anonymous: body.anonymous === true
    };
};

// ==========================================
// GET /api/incidents/map
// ==========================================

const validateMapQuery = (query = {}) => {

    const latitude = Number(query.lat);
    const longitude = Number(query.lng);

    const hasCentre =
        Number.isFinite(latitude) && Number.isFinite(longitude) &&
        latitude >= -90 && latitude <= 90 &&
        longitude >= -180 && longitude <= 180;

    const radiusRaw = Number(query.radius);
    const radiusMeters = Number.isFinite(radiusRaw) && radiusRaw > 0
        ? Math.min(radiusRaw, MAX_RADIUS_METERS)
        : DEFAULT_RADIUS_METERS;

    // Comma-separated, so one query string can carry the whole filter chip row.
    const categories = isNonEmptyString(query.categories)
        ? query.categories
            .split(",")
            .map((value) => value.trim())
            .filter((value) => INCIDENT_CATEGORY_VALUES.includes(value))
        : [];

    const statuses = isNonEmptyString(query.status)
        ? query.status
            .split(",")
            .map((value) => value.trim())
            .filter((value) => INCIDENT_STATUS_VALUES.includes(value))
        : [];

    const daysRaw = Number(query.days);
    const days = Number.isFinite(daysRaw) && daysRaw > 0
        ? Math.min(daysRaw, MAP_FRESHNESS_DAYS)
        : MAP_FRESHNESS_DAYS;

    const limitRaw = Number(query.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.trunc(limitRaw), MAX_MAP_RESULTS)
        : MAX_MAP_RESULTS;

    return {
        latitude: hasCentre ? latitude : null,
        longitude: hasCentre ? longitude : null,
        radiusMeters,
        categories,
        statuses,
        days,
        limit
    };
};

// ==========================================
// Params
// ==========================================

const validateIncidentId = (params = {}) => {

    const id = normalizeText(params.id);

    if (!isObjectId(id)) {
        throw ApiError.badRequest("Invalid incident ID");
    }

    return { id };
};

const validateVote = (body = {}) => {

    const kind = normalizeText(body.vote);

    if (kind !== "confirm" && kind !== "dispute") {
        throw ApiError.badRequest("Vote must be 'confirm' or 'dispute'");
    }

    return { kind };
};

module.exports = {
    validateCreateIncident,
    validateMapQuery,
    validateIncidentId,
    validateVote,
    validateComment
};
