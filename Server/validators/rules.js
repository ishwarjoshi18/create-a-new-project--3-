const mongoose = require("mongoose");

const ApiError = require("../utils/ApiError");

// ==========================================
// Shared Validation Primitives
// ==========================================

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const PHONE_REGEX = /^\d{10}$/;

const MIN_PASSWORD_LENGTH = 8;

const isNonEmptyString = (value) =>
    typeof value === "string" && value.trim().length > 0;

const isEmail = (value) =>
    isNonEmptyString(value) && EMAIL_REGEX.test(value.trim());

const isPhone = (value) =>
    isNonEmptyString(value) && PHONE_REGEX.test(value.trim());

const isObjectId = (value) =>
    isNonEmptyString(value) && mongoose.Types.ObjectId.isValid(value.trim());

// A location is only usable if it has real numeric coordinates in range and a
// human readable address. NaN is explicitly rejected: it is typeof "number".
const isValidLocation = (location) => {

    if (!location || typeof location !== "object") return false;

    const { latitude, longitude, address } = location;

    return (
        Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -90 && latitude <= 90 &&
        longitude >= -180 && longitude <= 180 &&
        isNonEmptyString(address)
    );
};

// Rejects the request unless every listed field is present and non-blank.
const requireFields = (source, fields, message) => {

    const missing = fields.filter((field) => {

        const value = source?.[field];

        if (value === undefined || value === null) return true;

        return typeof value === "string" && value.trim().length === 0;
    });

    if (missing.length) {
        throw ApiError.badRequest(message, missing.map((f) => `${f} is required`));
    }
};

const normalizeEmail = (value) =>
    isNonEmptyString(value) ? value.trim().toLowerCase() : "";

const normalizeText = (value) =>
    isNonEmptyString(value) ? value.trim() : "";

// A leading/trailing space is an easy mistake (autocorrect, a copy-paste, a
// phone keyboard) and, left in, silently becomes part of the credential —
// hashed on signup, compared on login — so it is stripped before any check.
const normalizePassword = (value) =>
    typeof value === "string" ? value.trim() : "";

// `requireMinLength` is skipped for login: a password created under a past
// (or future) minimum must still be able to sign in, so login only rejects
// a missing or whitespace-only value.
const validatePassword = (rawValue, { requireMinLength = false } = {}) => {

    if (typeof rawValue !== "string" || rawValue.length === 0) {
        throw ApiError.badRequest("Password is required");
    }

    const password = normalizePassword(rawValue);

    if (!password) {
        throw ApiError.badRequest("Password cannot be empty or contain only spaces");
    }

    if (requireMinLength && password.length < MIN_PASSWORD_LENGTH) {
        throw ApiError.badRequest(
            `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
        );
    }

    return password;
};

module.exports = {
    MIN_PASSWORD_LENGTH,
    isNonEmptyString,
    isEmail,
    isPhone,
    isObjectId,
    isValidLocation,
    requireFields,
    normalizeEmail,
    normalizeText,
    normalizePassword,
    validatePassword
};
