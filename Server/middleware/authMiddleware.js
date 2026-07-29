const jwt = require("jsonwebtoken");

const ApiError = require("../utils/ApiError");

// ==========================================
// Authentication Middleware
// ==========================================
//
// Verifies a Bearer token and attaches the decoded payload to req.user.
// Errors are forwarded to the central error handler rather than being
// formatted here.

const authMiddleware = (req, res, next) => {

    try {

        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            throw ApiError.unauthorized("Access Denied. Token Missing");
        }

        const token = authHeader.split(" ")[1];

        if (!token) {
            throw ApiError.unauthorized("Invalid Token Format");
        }

        // Throws JsonWebTokenError / TokenExpiredError, both mapped to 401
        // by the central error handler.
        req.user = jwt.verify(token, process.env.JWT_SECRET);

        next();

    } catch (error) {

        next(error);
    }
};

// ==========================================
// Role Guard
// ==========================================
//
// NOT currently applied to any route. Journey and Guardian endpoints remain
// open by design for now.
//
// TODO(security): Journey and Guardian routes are unauthenticated. Anyone who
// knows a sheildId or journeyId can start a journey, trigger SOS, or read
// journey history and guardian dashboards. Apply authMiddleware + requireRole
// to those routers, and add an ownership check so a caller can only act on
// their own journeys, before this goes to production.

const requireRole = (...allowedRoles) => (req, res, next) => {

    if (!req.user) {
        return next(ApiError.unauthorized("Access Denied. Token Missing"));
    }

    if (!allowedRoles.includes(req.user.role)) {
        return next(ApiError.forbidden("You do not have access to this resource"));
    }

    next();
};

module.exports = authMiddleware;
module.exports.authMiddleware = authMiddleware;
module.exports.requireRole = requireRole;
