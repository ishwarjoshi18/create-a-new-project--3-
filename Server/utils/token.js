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

// `demo` is additive and defaults to false, so every existing call site
// (plain `signUserToken(user)`) signs the exact same payload it always has.
// True only for the token issued by POST /api/auth/demo. It is safe to bake
// into the token, unlike isAdmin: it never changes for the life of the
// account, so there is no revocation window to worry about.
const signUserToken = (user, { demo = false } = {}) =>
    jwt.sign(
        {
            id: user._id,
            sheildId: user.sheildId,
            role: ROLES.USER,
            ...(demo ? { demo: true } : {})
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
