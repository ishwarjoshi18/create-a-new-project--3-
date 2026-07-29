// ==========================================
// Operational API Error
// ==========================================
//
// Thrown by controllers/services for expected failures (bad input, missing
// record, auth problems). The central error handler turns these into a
// formatted response with the given status code.
//
// Errors that are NOT an ApiError are treated as unexpected/programmer errors
// and are reported to the client as a generic 500.

class ApiError extends Error {

    constructor(statusCode, message, details) {

        super(message);

        this.name = "ApiError";
        this.statusCode = statusCode;
        this.isOperational = true;

        if (details) this.details = details;

        Error.captureStackTrace(this, this.constructor);
    }

    static badRequest(message, details) {
        return new ApiError(400, message, details);
    }

    static unauthorized(message = "Unauthorized") {
        return new ApiError(401, message);
    }

    static forbidden(message = "Forbidden") {
        return new ApiError(403, message);
    }

    static notFound(message = "Not Found") {
        return new ApiError(404, message);
    }

    static conflict(message) {
        return new ApiError(409, message);
    }
}

module.exports = ApiError;
