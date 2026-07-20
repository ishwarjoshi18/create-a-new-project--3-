const ApiError = require("../utils/ApiError");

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
// Signup Payload
// ==========================================
//
// Returns the sanitized payload. Error messages are kept identical to the
// previous inline checks so existing clients see no change.

const validateSignup = (body) => {

    requireFields(
        body,
        ["fullName", "email", "phone", "password"],
        "All fields are required"
    );

    const fullName = normalizeText(body.fullName);
    const email = normalizeEmail(body.email);
    const phone = normalizeText(body.phone);
    const { password } = body;

    if (!isEmail(email)) {
        throw ApiError.badRequest("Invalid email address");
    }

    if (!isPhone(phone)) {
        throw ApiError.badRequest("Phone number must contain exactly 10 digits");
    }

    if (!isNonEmptyString(password) || password.length < MIN_PASSWORD_LENGTH) {
        throw ApiError.badRequest(
            `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
        );
    }

    return { fullName, email, phone, password };
};

// ==========================================
// Login Payload
// ==========================================

const validateLogin = (body) => {

    requireFields(
        body,
        ["email", "password"],
        "Email and Password are required"
    );

    return {
        email: normalizeEmail(body.email),
        password: body.password
    };
};

module.exports = {
    validateSignup,
    validateLogin
};
