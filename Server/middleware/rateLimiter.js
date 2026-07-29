// Rate limiting.
//
// Closes the TODO left on authRoutes: /login and /signup were unthrottled and
// open to credential stuffing. Guardian login shares the same exposure, and
// the Maps-backed endpoints are worth protecting for a different reason —
// every geocode and every journey start costs money.
//
// Limits are per-IP and in-memory. That is correct for a single node and is
// stated plainly rather than implied: behind more than one instance this needs
// a shared store (the `store` option takes a Redis adapter), because an
// attacker would otherwise get N times the allowance.

const rateLimit = require("express-rate-limit");

const MINUTE = 60 * 1000;

// Tests and local development would otherwise trip limits during a normal
// click-through, and an automated regression run looks exactly like an attack.
const DISABLED = process.env.NODE_ENV === "test" || process.env.RATE_LIMIT_DISABLED === "true";

const passthrough = (req, res, next) => next();

// One shape for every limiter, so a throttled response is indistinguishable
// from any other API error to the client code that handles it.
const build = ({ windowMs, max, message, skipSuccessfulRequests = false }) => {

    if (DISABLED) return passthrough;

    return rateLimit({
        windowMs,
        max,
        skipSuccessfulRequests,
        // Modern draft-7 headers; the deprecated X-RateLimit-* set is off.
        standardHeaders: "draft-7",
        legacyHeaders: false,
        // Matches utils/apiResponse so the client's error normaliser reads it
        // without a special case.
        handler: (req, res) =>
            res.status(429).json({
                success: false,
                message,
                errors: []
            })
    });
};

// ==========================================
// Credentials
// ==========================================
//
// skipSuccessfulRequests: a person typing their own password correctly should
// never be locked out. Only failures count, so the budget is spent by guessing.

const loginLimiter = build({
    windowMs: 15 * MINUTE,
    max: 10,
    skipSuccessfulRequests: true,
    message: "Too many sign-in attempts. Please wait 15 minutes and try again."
});

// Registration is throttled on all requests: a successful signup is itself the
// thing being abused when someone scripts account creation.
const signupLimiter = build({
    windowMs: 60 * MINUTE,
    max: 5,
    message: "Too many accounts created from this network. Please try again later."
});

// ==========================================
// Billable endpoints
// ==========================================
//
// Geocoding and journey creation both call Google. These limits are about the
// bill, not about security.

const mapsLimiter = build({
    windowMs: 1 * MINUTE,
    max: 30,
    message: "Too many location lookups. Please slow down."
});

const journeyStartLimiter = build({
    windowMs: 10 * MINUTE,
    max: 12,
    message: "Too many journeys started. Please wait a few minutes."
});

// Rerouting. A Directions call with alternatives is the most expensive Maps
// request the app makes, and it fires from a GPS loop rather than a button, so
// it gets its own budget rather than sharing the geocoding one. The client
// additionally holds a cooldown between reroutes; this is the backstop for a
// client that stops honouring it.
const directionsLimiter = build({
    windowMs: 10 * MINUTE,
    max: 15,
    message: "Too many route recalculations. Please wait a few minutes."
});

// The LLM providers bill per call and are slow enough to be a denial-of-service
// vector on their own.
const aiLimiter = build({
    windowMs: 1 * MINUTE,
    max: 20,
    message: "Too many AI requests. Please wait a moment."
});

// Incident reports are public-facing content on a shared map, and anonymous
// ones carry no visible author to shame. A flood would poison the map for
// everyone, so filing is capped well above genuine use — nobody legitimately
// reports twelve hazards in ten minutes.
const incidentReportLimiter = build({
    windowMs: 10 * MINUTE,
    max: 12,
    message: "Too many incident reports. Please wait a few minutes."
});

// Uploads are the most expensive request this API accepts: each one buffers
// up to 16 MB, hashes it, sniffs it and writes it to storage. Throttled well
// above genuine use — four attachments per report, a handful of reports — but
// far below what it takes to exhaust memory or fill a disk.
const uploadLimiter = build({
    windowMs: 10 * MINUTE,
    max: 30,
    message: "Too many uploads. Please wait a few minutes."
});

// ==========================================
// Baseline
// ==========================================
//
// A wide net over everything else. High enough that the app's own polling and
// a normal session never notice it.

const apiLimiter = build({
    windowMs: 1 * MINUTE,
    max: 240,
    message: "Too many requests. Please slow down."
});

module.exports = {
    apiLimiter,
    loginLimiter,
    signupLimiter,
    mapsLimiter,
    directionsLimiter,
    journeyStartLimiter,
    aiLimiter,
    incidentReportLimiter,
    uploadLimiter,
    RATE_LIMIT_DISABLED: DISABLED
};
