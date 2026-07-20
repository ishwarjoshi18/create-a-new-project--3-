const ApiError = require("../utils/ApiError");

const { TRAVEL_MODES, DEFAULT_TRAVEL_MODE } = require("../constants/journey");

const {
    isObjectId,
    isValidLocation,
    requireFields,
    normalizeText
} = require("./rules");

// ==========================================
// Start Journey Payload
// ==========================================

const validateStartJourney = (body) => {

    requireFields(
        body,
        ["sheildId", "startLocation", "destination"],
        "Missing required fields"
    );

    const { startLocation, destination } = body;

    if (!isValidLocation(startLocation) || !isValidLocation(destination)) {
        throw ApiError.badRequest("Invalid location format");
    }

    return {
        sheildId: normalizeText(body.sheildId),
        startLocation,
        destination,
        travelMode: validateTravelMode(body.travelMode)
    };
};

// ==========================================
// Travel Mode
// ==========================================
//
// Optional: omitting it falls back to the schema default, so callers written
// before travel modes existed keep working unchanged.

const validateTravelMode = (value) => {

    if (value === undefined || value === null || value === "") {
        return DEFAULT_TRAVEL_MODE;
    }

    const travelMode = normalizeText(value);

    const match = TRAVEL_MODES.find(
        (m) => m.toLowerCase() === travelMode.toLowerCase()
    );

    if (!match) {
        throw ApiError.badRequest(
            `Travel mode must be one of: ${TRAVEL_MODES.join(", ")}`
        );
    }

    return match;
};

// ==========================================
// Update Live Location Payload
// ==========================================

const validateUpdateLocation = (body) => {

    requireFields(
        body,
        ["journeyId", "currentLocation"],
        "Journey ID and Current Location are required"
    );

    if (!isValidLocation(body.currentLocation)) {
        throw ApiError.badRequest("Invalid Location Format");
    }

    return {
        journeyId: validateJourneyId(body).journeyId,
        currentLocation: body.currentLocation
    };
};

// ==========================================
// Journey ID Only (SOS / Safe Arrival / End)
// ==========================================
//
// The ObjectId check is new: previously a malformed id reached Mongoose and
// raised a CastError, which surfaced to the client as a 500.

const validateJourneyId = (body) => {

    requireFields(body, ["journeyId"], "Journey ID is required");

    const journeyId = normalizeText(body.journeyId);

    if (!isObjectId(journeyId)) {
        throw ApiError.badRequest("Invalid Journey ID");
    }

    return { journeyId };
};

// ==========================================
// SHEild ID Route Param
// ==========================================

const validateSheildIdParam = (params) => {

    requireFields(params, ["sheildId"], "SHEild ID is required");

    return { sheildId: normalizeText(params.sheildId) };
};

module.exports = {
    validateStartJourney,
    validateUpdateLocation,
    validateJourneyId,
    validateSheildIdParam,
    validateTravelMode
};
