const ApiError = require("../utils/ApiError");

const {
    isNonEmptyString,
    isObjectId,
    normalizeText,
    requireFields
} = require("./rules");

const {
    NOTIFICATION_TYPE_VALUES,
    NOTIFICATION_TYPES,
    NOTIFICATION_AUDIENCE,
    NOTIFICATION_AUDIENCE_VALUES,
    NOTIFICATION_CATEGORIES,
    NOTIFICATION_SEVERITY_VALUES,
    NOTIFICATION_ACTIONS
} = require("../constants/notification");

const TITLE_MAX = 120;
const MESSAGE_MAX = 500;

// Data payloads travel to FCM as string->string. A large blob would be
// rejected by FCM anyway (4 KB limit), so it is capped here with a clear error
// rather than failing opaquely at send time.
const MAX_DATA_KEYS = 20;
const MAX_DATA_VALUE = 300;

// ==========================================
// POST /api/notifications/send
// ==========================================

const validateSendNotification = (body = {}) => {

    requireFields(body, ["title", "message", "type"], "Missing required notification fields");

    const title = normalizeText(body.title);
    const message = normalizeText(body.message);
    const type = normalizeText(body.type);

    if (title.length > TITLE_MAX) {
        throw ApiError.badRequest(`Title must be ${TITLE_MAX} characters or fewer`);
    }

    if (message.length > MESSAGE_MAX) {
        throw ApiError.badRequest(`Message must be ${MESSAGE_MAX} characters or fewer`);
    }

    if (!NOTIFICATION_TYPE_VALUES.includes(type)) {
        throw ApiError.badRequest(
            "Unknown notification type",
            [`type must be one of: ${NOTIFICATION_TYPE_VALUES.join(", ")}`]
        );
    }

    // Who receives it. Defaults to the guardian circle, which is what a manual
    // send from the app almost always means.
    const audience = isNonEmptyString(body.audience)
        ? normalizeText(body.audience)
        : NOTIFICATION_AUDIENCE.GUARDIAN;

    if (!NOTIFICATION_AUDIENCE_VALUES.includes(audience)) {
        throw ApiError.badRequest(
            "Invalid audience",
            [`audience must be one of: ${NOTIFICATION_AUDIENCE_VALUES.join(", ")}`]
        );
    }

    const category = isNonEmptyString(body.category)
        ? normalizeText(body.category)
        : undefined;

    if (category && !NOTIFICATION_CATEGORIES.includes(category)) {
        throw ApiError.badRequest(
            "Invalid category",
            [`category must be one of: ${NOTIFICATION_CATEGORIES.join(", ")}`]
        );
    }

    const severity = isNonEmptyString(body.severity)
        ? normalizeText(body.severity)
        : undefined;

    if (severity && !NOTIFICATION_SEVERITY_VALUES.includes(severity)) {
        throw ApiError.badRequest(
            "Invalid severity",
            [`severity must be one of: ${NOTIFICATION_SEVERITY_VALUES.join(", ")}`]
        );
    }

    if (body.journeyId !== undefined && body.journeyId !== null && !isObjectId(body.journeyId)) {
        throw ApiError.badRequest("Invalid journey ID");
    }

    // ------------------------------------------
    // Actions
    // ------------------------------------------

    const allowedActions = Object.values(NOTIFICATION_ACTIONS);

    const actions = Array.isArray(body.actions)
        ? body.actions.slice(0, 4).map((entry) => {

            const action = normalizeText(entry?.action);
            const label = normalizeText(entry?.label);

            if (!allowedActions.includes(action)) {
                throw ApiError.badRequest(
                    "Invalid notification action",
                    [`action must be one of: ${allowedActions.join(", ")}`]
                );
            }

            if (!label) {
                throw ApiError.badRequest("Every notification action needs a label");
            }

            const style = ["primary", "secondary", "danger"].includes(entry?.style)
                ? entry.style
                : "secondary";

            return { action, label: label.slice(0, 40), style };
        })
        : [];

    // ------------------------------------------
    // Data
    // ------------------------------------------

    const data = {};

    if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) {

        const entries = Object.entries(body.data);

        if (entries.length > MAX_DATA_KEYS) {
            throw ApiError.badRequest(`data may contain at most ${MAX_DATA_KEYS} keys`);
        }

        for (const [key, value] of entries) {

            if (value === undefined || value === null) continue;

            data[String(key).slice(0, 40)] = String(value).slice(0, MAX_DATA_VALUE);
        }
    }

    return {
        title: title.slice(0, TITLE_MAX),
        message: message.slice(0, MESSAGE_MAX),
        type,
        audience,
        category,
        severity,
        journeyId: body.journeyId || null,
        actions,
        data
    };
};

// ==========================================
// POST /api/notifications/token
// ==========================================

const validateTokenRegistration = (body = {}) => {

    requireFields(body, ["token"], "Device token is required");

    const token = normalizeText(body.token);

    // FCM web tokens are ~160 chars; the ceiling only guards against someone
    // posting a payload into the field.
    if (token.length < 20 || token.length > 4096) {
        throw ApiError.badRequest("That doesn't look like a valid device token");
    }

    const platform = ["web", "android", "ios"].includes(body.platform)
        ? body.platform
        : "web";

    return {
        token,
        platform,
        userAgent: isNonEmptyString(body.userAgent) ? body.userAgent.trim() : ""
    };
};

// ==========================================
// Params & query
// ==========================================

const validateNotificationId = (params = {}) => {

    const id = normalizeText(params.id);

    if (!isObjectId(id)) {
        throw ApiError.badRequest("Invalid notification ID");
    }

    return { id };
};

// Feed paging and filtering. All optional — the defaults return the newest
// page of everything.
const validateFeedQuery = (query = {}) => {

    const limitRaw = Number(query.limit);
    const limit = Number.isFinite(limitRaw)
        ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100)
        : 50;

    const skipRaw = Number(query.skip);
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.trunc(skipRaw) : 0;

    const status = query.status === "unread" || query.status === "read"
        ? query.status
        : undefined;

    const type = NOTIFICATION_TYPE_VALUES.includes(query.type) ? query.type : undefined;

    const category = NOTIFICATION_CATEGORIES.includes(query.category)
        ? query.category
        : undefined;

    return { limit, skip, status, type, category };
};

module.exports = {
    validateSendNotification,
    validateTokenRegistration,
    validateNotificationId,
    validateFeedQuery,
    NOTIFICATION_TYPES
};
