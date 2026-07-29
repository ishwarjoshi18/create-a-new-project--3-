const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const Guardian = require("../models/Guardian");
const User = require("../models/User");
const Journey = require("../models/Journey");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");
const { signGuardianToken } = require("../utils/token");
const { ID_PREFIX, generateUniqueId } = require("../utils/generateId");
const { syncAchievementsById } = require("../services/safetyIntelligenceService");
const { emitToUser, SERVER_EVENTS } = require("../realtime");
const timelineService = require("../services/timelineService");

const {
    validateGuardianSignup,
    validateGuardianLogin,
    validateAddGuardian,
    validateUpdateGuardian
} = require("../validators/guardianValidator");

const { MAX_GUARDIANS } = require("../constants/guardian");

const BCRYPT_ROUNDS = 10;

const ACTIVE_JOURNEY_STATUSES = ["Active", "Emergency"];

// How far back the guardian portal can look. Enough for a replay list and an
// emergency record without shipping a full history on every dashboard poll.
const RECENT_JOURNEY_LIMIT = 20;

// ==========================================
// Serializers
// ==========================================

const toPublicGuardian = (guardian) => ({
    guardianId: guardian.guardianId,
    guardianName: guardian.guardianName,
    relation: guardian.relation,
    sheildId: guardian.sheildId
});

// Fuller shape for the owner's own guardian list, including the contact
// details needed to call them and the id needed to edit/delete.
const toOwnedGuardian = (guardian) => ({
    _id: guardian._id,
    guardianId: guardian.guardianId,
    guardianName: guardian.guardianName,
    relation: guardian.relation,
    phone: guardian.phone,
    email: guardian.email || "",
    isRegistered: !!guardian.isRegistered,
    createdAt: guardian.createdAt
});

// ==========================================
// Shared Helpers
// ==========================================

// Rejects when the circle is already full.
const assertCapacity = async (userId) => {

    const count = await Guardian.countDocuments({ linkedUser: userId });

    if (count >= MAX_GUARDIANS) {
        throw ApiError.badRequest(
            `You can have a maximum of ${MAX_GUARDIANS} guardians. Remove one to add another.`
        );
    }
};

// Rejects when the phone/email already exists in this user's circle.
// `exceptId` skips the guardian being updated.
const assertNoDuplicate = async (userId, { phone, email }, exceptId) => {

    const or = [];
    if (phone) or.push({ phone });
    if (email) or.push({ email });

    if (!or.length) return;

    const clash = await Guardian.findOne({
        linkedUser: userId,
        $or: or,
        ...(exceptId ? { _id: { $ne: exceptId } } : {})
    })
        .select("phone email")
        .lean();

    if (!clash) return;

    throw ApiError.conflict(
        clash.phone === phone
            ? "A guardian with this phone number is already in your circle"
            : "A guardian with this email is already in your circle"
    );
};

// Resolves :id as either a Mongo _id or a GRD-xxxxxx guardianId, and verifies
// the caller owns it.
const findOwnedGuardian = async (id, userId) => {

    const query = mongoose.Types.ObjectId.isValid(id)
        ? { _id: id }
        : { guardianId: id };

    const guardian = await Guardian.findOne(query);

    if (!guardian) {
        throw ApiError.notFound("Guardian not found");
    }

    if (String(guardian.linkedUser) !== String(userId)) {
        throw ApiError.forbidden("This guardian isn't part of your circle");
    }

    return guardian;
};

// ==========================================
// Guardian Signup
// ==========================================

const guardianSignup = asyncHandler(async (req, res) => {

    // Validation runs first. Previously the password length check happened
    // after two database round-trips.
    const {
        sheildId,
        guardianName,
        phone,
        email,
        password,
        relation
    } = validateGuardianSignup(req.body);

    const user = await User.findOne({ sheildId }).select("_id guardianIds");

    if (!user) {
        throw ApiError.notFound("Invalid SHEild ID");
    }

    await assertCapacity(user._id);

    const existingGuardian = await Guardian.exists({
        $or: [
            { phone },
            ...(email ? [{ email }] : [])
        ]
    });

    if (existingGuardian) {
        throw ApiError.conflict("Guardian already registered");
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const guardianId = await generateUniqueId(
        Guardian,
        "guardianId",
        ID_PREFIX.GUARDIAN
    );

    const guardian = await Guardian.create({
        guardianId,
        sheildId,
        guardianName,
        phone,
        email,
        password: hashedPassword,
        relation,
        isRegistered: true,
        linkedUser: user._id
    });

    // Link the guardian to the user. If this fails the guardian would be
    // orphaned (registered, but not listed on the user), so it is rolled back.
    try {

        await User.updateOne(
            { _id: user._id },
            { $addToSet: { guardianIds: guardian._id } }
        );

    } catch (error) {

        await Guardian.deleteOne({ _id: guardian._id });

        throw error;
    }

    // Unlocks the "First Guardian Added" badge. Failing to award a badge must
    // never fail a successful guardian registration.
    try {
        await syncAchievementsById(user._id);
    } catch (error) {
        console.error("⚠️  Achievement sync failed after guardian signup:", error.message);
    }

    // A guardian claiming their account is worth knowing about immediately:
    // it is the moment the circle actually gains a watcher.
    emitToUser(sheildId, SERVER_EVENTS.GUARDIAN_CONNECTED, {
        guardianId: guardian.guardianId,
        name: guardian.guardianName,
        relation: guardian.relation,
        registered: true
    });

    return sendSuccess(res, {
        status: 201,
        message: "Guardian Registered Successfully",
        data: { guardian: toPublicGuardian(guardian) }
    });
});

// ==========================================
// Guardian Login
// ==========================================

const guardianLogin = asyncHandler(async (req, res) => {

    const { phone, password } = validateGuardianLogin(req.body);

    // password is select:false on the schema.
    const guardian = await Guardian.findOne({ phone }).select("+password");

    // Same generic error for unknown phone, an unclaimed contact (added by a
    // user but never registered, so no password) and a wrong password — so
    // none of those states can be probed from outside.
    if (
        !guardian ||
        !guardian.password ||
        !(await bcrypt.compare(password, guardian.password))
    ) {
        throw ApiError.unauthorized("Invalid phone or password");
    }

    const token = signGuardianToken(guardian);

    return sendSuccess(res, {
        message: "Guardian Login Successful",
        data: {
            token,
            guardian: toPublicGuardian(guardian)
        }
    });
});

// ==========================================
// Guardian Dashboard
// ==========================================

const getGuardianDashboard = asyncHandler(async (req, res) => {

    const { guardianId } = req.params;

    if (!guardianId) {
        throw ApiError.badRequest("Guardian ID is required");
    }

    // A guardian may only open their OWN dashboard. Without this, any valid
    // guardian token could read another user's contact details and live
    // journey location by guessing a guardianId.
    if (req.user?.guardianId !== guardianId) {
        throw ApiError.forbidden("You can only view your own dashboard");
    }

    // Resolves guardian + linked user in a single round-trip via the existing
    // linkedUser ref, replacing the previous Guardian -> User-by-sheildId
    // sequence.
    const guardian = await Guardian.findOne({ guardianId })
        .populate("linkedUser", "fullName sheildId email phone")
        .lean();

    if (!guardian) {
        throw ApiError.notFound("Guardian not found");
    }

    // Fallback for legacy guardian documents saved without linkedUser.
    const user = guardian.linkedUser
        || await User.findOne({ sheildId: guardian.sheildId })
            .select("fullName sheildId email phone")
            .lean();

    if (!user) {
        throw ApiError.notFound("Linked user not found");
    }

    const activeJourney = await Journey.findOne({
        userId: user._id,
        status: { $in: ACTIVE_JOURNEY_STATUSES }
    }).lean();

    // "Guardian viewed journey" on the live journey's timeline, so the
    // traveller can see their circle was actually watching. The dashboard
    // polls, so the recorder de-duplicates within a one-minute window — this
    // records attention, not request count. Never allowed to fail the
    // dashboard.
    if (activeJourney) {
        try {
            await timelineService.recordGuardianViewed(activeJourney, {
                sheildId: guardian.sheildId,
                guardianName: guardian.guardianName,
                relation: guardian.relation
            });
        } catch (error) {
            console.error("⚠️  Timeline (guardian-viewed) failed:", error.message);
        }
    }

    // Recent journeys, so the portal can replay a completed one and show a
    // record of past emergencies rather than only the live moment. Additive:
    // the existing fields above are untouched.
    //
    // Projected deliberately. A guardian is trusted with where the person they
    // protect is going, not with every field on the document, and the full
    // nearby-places arrays would multiply the payload for no benefit here.
    const recentJourneys = await Journey.find({
        userId: user._id,
        status: { $nin: ACTIVE_JOURNEY_STATUSES }
    })
        .sort({ createdAt: -1 })
        .limit(RECENT_JOURNEY_LIMIT)
        .select(
            "startLocation destination travelMode status startedAt endedAt " +
            "safeArrivalTime safeArrivalConfirmed hadEmergency emergencyTime " +
            "emergencyResolvedAt distanceMeters durationSeconds routeDistance " +
            "estimatedDuration safetyScore riskLevel polyline guardianIds createdAt"
        )
        .lean();

    // Only the journeys that actually went wrong, newest first. Derived from
    // hadEmergency, which — unlike isEmergency — is never reset on completion,
    // so it survives as a permanent record.
    const emergencyHistory = recentJourneys
        .filter((journey) => journey.hadEmergency)
        .map((journey) => ({
            journeyId: journey._id,
            startedAt: journey.startedAt,
            emergencyTime: journey.emergencyTime,
            emergencyResolvedAt: journey.emergencyResolvedAt,
            // Null when the emergency was never marked resolved.
            resolvedInSeconds:
                journey.emergencyResolvedAt && journey.emergencyTime
                    ? Math.max(
                        0,
                        Math.round(
                            (new Date(journey.emergencyResolvedAt) -
                                new Date(journey.emergencyTime)) / 1000
                        )
                    )
                    : null,
            resolvedSafely: !!journey.safeArrivalConfirmed,
            from: journey.startLocation?.address || "",
            to: journey.destination?.address || ""
        }));

    return sendSuccess(res, {
        data: {
            guardian: {
                guardianId: guardian.guardianId,
                guardianName: guardian.guardianName,
                relation: guardian.relation
            },
            user: {
                fullName: user.fullName,
                sheildId: user.sheildId,
                email: user.email,
                phone: user.phone
            },
            activeJourney,
            recentJourneys,
            emergencyHistory
        }
    });
});

// ==========================================
// Add Guardian (authenticated user)
// ==========================================
//
// Creates a guardian contact linked to the caller. No password is set: the
// guardian can claim the account later via the existing signup flow.

const addGuardian = asyncHandler(async (req, res) => {

    const { guardianName, phone, email, relation } = validateAddGuardian(req.body);

    const user = await User.findById(req.user.id).select("_id sheildId");

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    await assertCapacity(user._id);
    await assertNoDuplicate(user._id, { phone, email });

    const guardianId = await generateUniqueId(
        Guardian,
        "guardianId",
        ID_PREFIX.GUARDIAN
    );

    const guardian = await Guardian.create({
        guardianId,
        sheildId: user.sheildId,
        guardianName,
        phone,
        email,
        relation,
        isRegistered: false,
        linkedUser: user._id
    });

    // Same rollback as signup: an unlinked guardian would be orphaned.
    try {
        await User.updateOne(
            { _id: user._id },
            { $addToSet: { guardianIds: guardian._id } }
        );
    } catch (error) {
        await Guardian.deleteOne({ _id: guardian._id });
        throw error;
    }

    try {
        await syncAchievementsById(user._id);
    } catch (error) {
        console.error("⚠️  Achievement sync failed after adding guardian:", error.message);
    }

    return sendSuccess(res, {
        status: 201,
        message: "Guardian Added Successfully",
        data: { guardian: toOwnedGuardian(guardian) }
    });
});

// ==========================================
// Update Guardian
// ==========================================

const updateGuardian = asyncHandler(async (req, res) => {

    const updates = validateUpdateGuardian(req.body);

    const guardian = await findOwnedGuardian(req.params.id, req.user.id);

    await assertNoDuplicate(
        guardian.linkedUser,
        { phone: updates.phone, email: updates.email },
        guardian._id
    );

    Object.assign(guardian, updates);

    await guardian.save();

    return sendSuccess(res, {
        message: "Guardian Updated Successfully",
        data: { guardian: toOwnedGuardian(guardian) }
    });
});

// ==========================================
// Delete Guardian
// ==========================================

const deleteGuardian = asyncHandler(async (req, res) => {

    const guardian = await findOwnedGuardian(req.params.id, req.user.id);

    await Guardian.deleteOne({ _id: guardian._id });

    // Keep the user's guardianIds consistent, otherwise the count shown
    // across the app would drift.
    await User.updateOne(
        { _id: guardian.linkedUser },
        { $pull: { guardianIds: guardian._id } }
    );

    return sendSuccess(res, {
        message: "Guardian Removed Successfully",
        data: { guardianId: guardian.guardianId }
    });
});

module.exports = {
    guardianSignup,
    guardianLogin,
    getGuardianDashboard,
    addGuardian,
    updateGuardian,
    deleteGuardian,
    toOwnedGuardian
};
