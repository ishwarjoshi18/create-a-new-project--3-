const ApiError = require("../utils/ApiError");

const { RELATIONS } = require("../constants/guardian");

const {
    MIN_PASSWORD_LENGTH,
    isEmail,
    isPhone,
    isNonEmptyString,
    requireFields,
    normalizeEmail,
    normalizeText
} = require("./rules");

// ==========================================
// Guardian Signup Payload
// ==========================================
//
// email stays optional (the schema defaults it to ""), matching the previous
// behaviour. It is only format-checked when actually supplied.

const validateGuardianSignup = (body) => {

    requireFields(
        body,
        ["sheildId", "guardianName", "phone", "password", "relation"],
        "All required fields must be provided"
    );

    const sheildId = normalizeText(body.sheildId);
    const guardianName = normalizeText(body.guardianName);
    const phone = normalizeText(body.phone);
    const relation = normalizeText(body.relation);
    const email = normalizeEmail(body.email);
    const { password } = body;

    if (!isPhone(phone)) {
        throw ApiError.badRequest("Phone number must contain exactly 10 digits");
    }

    if (email && !isEmail(email)) {
        throw ApiError.badRequest("Invalid email address");
    }

    if (!isNonEmptyString(password) || password.length < MIN_PASSWORD_LENGTH) {
        throw ApiError.badRequest(
            `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
        );
    }

    return { sheildId, guardianName, phone, email, password, relation };
};

// ==========================================
// Guardian Login Payload
// ==========================================

const validateGuardianLogin = (body) => {

    requireFields(
        body,
        ["phone", "password"],
        "Phone and Password are required"
    );

    return {
        phone: normalizeText(body.phone),
        password: body.password
    };
};

// ==========================================
// Relationship
// ==========================================

const validateRelation = (value) => {

    const relation = normalizeText(value);

    // Case-insensitive match, returned in the catalogue's canonical casing.
    const match = RELATIONS.find(
        (r) => r.toLowerCase() === relation.toLowerCase()
    );

    if (!match) {
        throw ApiError.badRequest(
            `Relationship must be one of: ${RELATIONS.join(", ")}`
        );
    }

    return match;
};

// ==========================================
// Add Guardian (user-initiated)
// ==========================================
//
// No password: this creates a guardian contact, not a login. The guardian can
// later claim the account through the existing signup flow.

const validateAddGuardian = (body) => {

    requireFields(
        body,
        ["guardianName", "phone", "relation"],
        "Guardian name, phone and relationship are required"
    );

    const guardianName = normalizeText(body.guardianName);
    const phone = normalizeText(body.phone);
    const email = normalizeEmail(body.email);

    if (guardianName.length < 2) {
        throw ApiError.badRequest("Guardian name must be at least 2 characters");
    }

    if (!isPhone(phone)) {
        throw ApiError.badRequest("Phone number must contain exactly 10 digits");
    }

    if (email && !isEmail(email)) {
        throw ApiError.badRequest("Invalid email address");
    }

    return {
        guardianName,
        phone,
        email,
        relation: validateRelation(body.relation)
    };
};

// ==========================================
// Update Guardian
// ==========================================
//
// Partial update: only the supplied fields are changed. At least one editable
// field must be present.

const validateUpdateGuardian = (body) => {

    const updates = {};

    if (body?.guardianName !== undefined) {
        const guardianName = normalizeText(body.guardianName);
        if (guardianName.length < 2) {
            throw ApiError.badRequest("Guardian name must be at least 2 characters");
        }
        updates.guardianName = guardianName;
    }

    if (body?.phone !== undefined) {
        const phone = normalizeText(body.phone);
        if (!isPhone(phone)) {
            throw ApiError.badRequest("Phone number must contain exactly 10 digits");
        }
        updates.phone = phone;
    }

    if (body?.email !== undefined) {
        const email = normalizeEmail(body.email);
        if (email && !isEmail(email)) {
            throw ApiError.badRequest("Invalid email address");
        }
        updates.email = email;
    }

    if (body?.relation !== undefined) {
        updates.relation = validateRelation(body.relation);
    }

    if (!Object.keys(updates).length) {
        throw ApiError.badRequest("No changes provided");
    }

    return updates;
};

module.exports = {
    validateGuardianSignup,
    validateGuardianLogin,
    validateAddGuardian,
    validateUpdateGuardian,
    validateRelation
};
