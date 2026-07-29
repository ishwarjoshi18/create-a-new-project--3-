const User = require("../models/User");

const ApiError = require("../utils/ApiError");
const { ROLES } = require("../utils/token");

// ==========================================
// Admin Guard
// ==========================================
//
// Runs AFTER authMiddleware, which has already verified the token. This adds
// one thing: does the account behind that token still hold moderation
// privilege, right now.
//
// Checked against the DATABASE rather than a token claim, deliberately:
//
//   * Authentication is untouched. Nothing about how tokens are signed,
//     issued or verified changes to support admin.
//   * Revocation is immediate. A claim baked into a JWT stays valid for the
//     token's full 7-day lifetime after the privilege is removed — which, for
//     the ability to hide other people's harassment reports, is not
//     acceptable.
//
// The cost is one indexed lookup per admin request. Admin traffic is a
// rounding error next to journey traffic, so this is the right trade.

const adminMiddleware = async (req, res, next) => {

    try {

        if (!req.user?.id) {
            throw ApiError.unauthorized("Access Denied. Token Missing");
        }

        // A guardian token can never be an admin token: guardian ids address
        // the Guardian collection, and looking one up here would either miss
        // or, worse, collide with an unrelated User document.
        if (req.user.role === ROLES.GUARDIAN) {
            throw ApiError.forbidden("Moderation is not available to guardian accounts");
        }

        const user = await User.findById(req.user.id)
            .select("_id fullName isAdmin")
            .lean();

        if (!user) {
            throw ApiError.unauthorized("Account no longer exists");
        }

        if (!user.isAdmin) {
            // Same 403 whether the account exists without privilege or the
            // caller is probing: the response must not confirm which.
            throw ApiError.forbidden("You don't have moderation access");
        }

        // Attached so controllers can attribute audit entries without a second
        // lookup.
        req.admin = {
            id: String(user._id),
            name: user.fullName || ""
        };

        return next();

    } catch (error) {

        return next(error);
    }
};

module.exports = adminMiddleware;
