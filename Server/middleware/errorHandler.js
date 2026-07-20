const ApiError = require("../utils/ApiError");
const { sendError } = require("../utils/apiResponse");

const isProduction = () => process.env.NODE_ENV === "production";

// ==========================================
// 404 Handler
// ==========================================

const notFoundHandler = (req, res) =>
    sendError(res, {
        status: 404,
        message: "Route Not Found"
    });

// ==========================================
// Duplicate Key (E11000) -> 409
// ==========================================
//
// Closes the race between an "already exists" pre-check and the actual
// insert, which previously surfaced to the client as a 500.

const describeDuplicateKey = (error) => {

    const field = Object.keys(error.keyPattern || error.keyValue || {})[0];

    if (!field) return "Record already exists";

    const label = {
        email: "Email",
        phone: "Phone number",
        sheildId: "SHEild ID",
        guardianId: "Guardian ID"
    }[field] || field;

    return `${label} is already registered`;
};

// ==========================================
// Central Error Handler
// ==========================================

// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity
const errorHandler = (error, req, res, next) => {

    // Expected, thrown deliberately by a controller or service.
    if (error instanceof ApiError) {
        return sendError(res, {
            status: error.statusCode,
            message: error.message,
            data: error.details ? { errors: error.details } : {}
        });
    }

    if (error?.code === 11000) {
        return sendError(res, {
            status: 409,
            message: describeDuplicateKey(error)
        });
    }

    if (error?.name === "ValidationError") {
        return sendError(res, {
            status: 400,
            message: "Validation failed",
            data: {
                errors: Object.values(error.errors).map((e) => e.message)
            }
        });
    }

    // Malformed ObjectId, e.g. an invalid journeyId in the request body.
    if (error?.name === "CastError") {
        return sendError(res, {
            status: 400,
            message: `Invalid value for '${error.path}'`
        });
    }

    if (error?.name === "JsonWebTokenError" || error?.name === "TokenExpiredError") {
        return sendError(res, {
            status: 401,
            message: "Invalid or Expired Token"
        });
    }

    // Anything reaching here is unexpected. Log it in full for the operator,
    // but never leak internals to the client in production.
    console.error("❌ Unhandled Error:", error);

    return sendError(res, {
        status: 500,
        message: "Internal Server Error",
        data: isProduction() ? {} : { error: error?.message }
    });
};

module.exports = {
    errorHandler,
    notFoundHandler
};
