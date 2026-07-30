const ApiError = require("../utils/ApiError");

const {
    isEmail,
    isPhone,
    requireFields,
    normalizeEmail,
    normalizeText,
    validatePassword
} = require("./rules");

// ==========================================
// Signup Payload
// ==========================================
//
// Returns the sanitized payload. Error messages are kept identical to the
// previous inline checks so existing clients see no change.

const validateSignup = (body) => {

    requireFields(
        body,
        ["fullName", "email", "phone"],
        "All fields are required"
    );

    const fullName = normalizeText(body.fullName);
    const email = normalizeEmail(body.email);
    const phone = normalizeText(body.phone);

    if (!isEmail(email)) {
        throw ApiError.badRequest("Invalid email address");
    }

    if (!isPhone(phone)) {
        throw ApiError.badRequest("Phone number must contain exactly 10 digits");
    }

    const password = validatePassword(body.password, { requireMinLength: true });

    return { fullName, email, phone, password };
};

// ==========================================
// Login Payload
// ==========================================

const validateLogin = (body) => {

    requireFields(
        body,
        ["email"],
        "Email is required"
    );

    return {
        email: normalizeEmail(body.email),
        password: validatePassword(body.password)
    };
};

module.exports = {
    validateSignup,
    validateLogin
};
