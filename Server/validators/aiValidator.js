const ApiError = require("../utils/ApiError");

const {
    isValidLocation,
    isObjectId,
    requireFields,
    normalizeText
} = require("./rules");

const { validateTravelMode } = require("./journeyValidator");

const MAX_QUESTION_LENGTH = 500;

// ==========================================
// Journey Risk Request
// ==========================================
//
// Deliberately does NOT require a journey to exist: this runs before one is
// created, which is the whole point of pre-journey risk analysis.

const validateRiskRequest = (body) => {

    requireFields(
        body,
        ["startLocation", "destination"],
        "Start location and destination are required"
    );

    if (!isValidLocation(body.startLocation) || !isValidLocation(body.destination)) {
        throw ApiError.badRequest("Invalid location format");
    }

    return {
        startLocation: body.startLocation,
        destination: body.destination,
        travelMode: validateTravelMode(body.travelMode)
    };
};

// ==========================================
// Assistant Request
// ==========================================

const validateAssistantRequest = (body) => {

    requireFields(body, ["question"], "A question is required");

    const question = normalizeText(body.question);

    if (question.length > MAX_QUESTION_LENGTH) {
        throw ApiError.badRequest(
            `Question must be under ${MAX_QUESTION_LENGTH} characters`
        );
    }

    return { question };
};

// ==========================================
// Journey Summary Request
// ==========================================

const validateSummaryRequest = (params) => {

    requireFields(params, ["journeyId"], "Journey ID is required");

    const journeyId = normalizeText(params.journeyId);

    if (!isObjectId(journeyId)) {
        throw ApiError.badRequest("Invalid Journey ID");
    }

    return { journeyId };
};

module.exports = {
    MAX_QUESTION_LENGTH,
    validateRiskRequest,
    validateAssistantRequest,
    validateSummaryRequest
};
