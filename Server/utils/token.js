const jwt = require("jsonwebtoken");

// ==========================================
// JWT Signing
// ==========================================
//
// Previously duplicated inline in authController and guardianController.
//
// The `role` claim is new and additive: existing claims are unchanged, but it
// lets middleware tell a user token from a guardian token. Both tokens were
// otherwise structurally identical.

const TOKEN_EXPIRY = process.env.JWT_EXPIRES_IN || "7d";

const ROLES = {
    USER: "user",
    GUARDIAN: "guardian"
};

const signUserToken = (user) =>
    jwt.sign(
        {
            id: user._id,
            sheildId: user.sheildId,
            role: ROLES.USER
        },
        process.env.JWT_SECRET,
        { expiresIn: TOKEN_EXPIRY }
    );

const signGuardianToken = (guardian) =>
    jwt.sign(
        {
            id: guardian._id,
            guardianId: guardian.guardianId,
            role: ROLES.GUARDIAN
        },
        process.env.JWT_SECRET,
        { expiresIn: TOKEN_EXPIRY }
    );

module.exports = {
    ROLES,
    signUserToken,
    signGuardianToken
};
