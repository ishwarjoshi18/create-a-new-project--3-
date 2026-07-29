const User = require("../models/User");
const Guardian = require("../models/Guardian");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const {
    getWeeklyAnalytics,
    getMonthlyAnalytics,
    getSafetyAnalytics
} = require("../services/analyticsService");

const { validateAnalyticsQuery } = require("../validators/analyticsValidator");
const { validateUpdateProfile } = require("../validators/userValidator");
const { toOwnedGuardian } = require("./guardianController");
const { ANALYTICS } = require("../constants/safety");
const { MAX_GUARDIANS } = require("../constants/guardian");

// ==========================================
// Get Logged In User Profile
// ==========================================

const getProfile = asyncHandler(async (req, res) => {

    // password is select:false on the schema, so the explicit "-password"
    // projection is no longer needed. .lean() skips hydrating a full Mongoose
    // document for what is a read-only response.
    const user = await User.findById(req.user.id).lean();

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    return sendSuccess(res, {
        data: { user }
    });
});

// ==========================================
// Update Profile
// ==========================================
//
// Only fullName, email and phone are editable. sheildId, trust score, safety
// level, streaks, badges and stats are derived or immutable and are rejected
// by the validator rather than silently ignored.
//
// A clash with another account's email/phone hits the unique index and is
// mapped to a 409 by the central error handler.

const updateProfile = asyncHandler(async (req, res) => {

    const updates = validateUpdateProfile(req.body);

    // Pre-check gives a friendlier message than the raw index violation.
    if (updates.email || updates.phone) {

        const or = [];
        if (updates.email) or.push({ email: updates.email });
        if (updates.phone) or.push({ phone: updates.phone });

        const clash = await User.findOne({
            _id: { $ne: req.user.id },
            $or: or
        })
            .select("email phone")
            .lean();

        if (clash) {
            throw ApiError.conflict(
                clash.email === updates.email
                    ? "That email address is already in use"
                    : "That phone number is already in use"
            );
        }
    }

    const user = await User.findByIdAndUpdate(
        req.user.id,
        { $set: updates },
        { new: true, runValidators: true },
    ).lean();

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    return sendSuccess(res, {
        message: "Profile Updated Successfully",
        data: { user }
    });
});

// ==========================================
// Guardian List
// ==========================================
//
// Lives on /api/user because it answers "who are MY guardians", scoped to the
// authenticated caller.

const getGuardians = asyncHandler(async (req, res) => {

    const guardians = await Guardian.find({ linkedUser: req.user.id })
        .sort({ createdAt: 1 })
        .lean();

    return sendSuccess(res, {
        data: {
            total: guardians.length,
            maxGuardians: MAX_GUARDIANS,
            guardians: guardians.map(toOwnedGuardian)
        }
    });
});

// ==========================================
// Weekly Analytics
// ==========================================
//
// Defaults to a rolling 7 day window, overridable with ?days=N.

const getWeeklyAnalyticsHandler = asyncHandler(async (req, res) => {

    const { days } = validateAnalyticsQuery(req.query, ANALYTICS.WEEKLY_DAYS);

    const analytics = await getWeeklyAnalytics(req.user.id, days);

    return sendSuccess(res, {
        data: { analytics }
    });
});

// ==========================================
// Monthly Analytics
// ==========================================
//
// Defaults to a rolling 30 day window, overridable with ?days=N.

const getMonthlyAnalyticsHandler = asyncHandler(async (req, res) => {

    const { days } = validateAnalyticsQuery(req.query, ANALYTICS.MONTHLY_DAYS);

    const analytics = await getMonthlyAnalytics(req.user.id, days);

    return sendSuccess(res, {
        data: { analytics }
    });
});

// ==========================================
// Personal Safety Analytics
// ==========================================
//
// The dashboard view: the monthly window plus the cards that needed their own
// aggregations. Additive — the two handlers above are unchanged.

const getSafetyAnalyticsHandler = asyncHandler(async (req, res) => {

    const { days } = validateAnalyticsQuery(req.query, ANALYTICS.MONTHLY_DAYS);

    const analytics = await getSafetyAnalytics(req.user.id, days);

    return sendSuccess(res, {
        data: { analytics }
    });
});

module.exports = {
    getProfile,
    updateProfile,
    getGuardians,
    getWeeklyAnalytics: getWeeklyAnalyticsHandler,
    getMonthlyAnalytics: getMonthlyAnalyticsHandler,
    getSafetyAnalytics: getSafetyAnalyticsHandler
};
