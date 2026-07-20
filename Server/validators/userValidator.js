const ApiError = require("../utils/ApiError");

const {
    isEmail,
    isPhone,
    normalizeEmail,
    normalizeText
} = require("./rules");

// ==========================================
// Update Profile Payload
// ==========================================
//
// Partial update over the three editable fields. Everything else on the user
// (sheildId, trustScore, safetyLevel, streaks, badges, stats) is derived or
// immutable and is deliberately not accepted here.

const EDITABLE_FIELDS = ["fullName", "email", "phone"];

const validateUpdateProfile = (body) => {

    const updates = {};

    if (body?.fullName !== undefined) {
        const fullName = normalizeText(body.fullName);
        if (fullName.length < 2) {
            throw ApiError.badRequest("Full name must be at least 2 characters");
        }
        updates.fullName = fullName;
    }

    if (body?.email !== undefined) {
        const email = normalizeEmail(body.email);
        if (!isEmail(email)) {
            throw ApiError.badRequest("Invalid email address");
        }
        updates.email = email;
    }

    if (body?.phone !== undefined) {
        const phone = normalizeText(body.phone);
        if (!isPhone(phone)) {
            throw ApiError.badRequest("Phone number must contain exactly 10 digits");
        }
        updates.phone = phone;
    }

    if (!Object.keys(updates).length) {
        throw ApiError.badRequest(
            `Provide at least one field to update: ${EDITABLE_FIELDS.join(", ")}`
        );
    }

    return updates;
};

module.exports = {
    EDITABLE_FIELDS,
    validateUpdateProfile
};
