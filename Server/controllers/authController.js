const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");
const { signUserToken } = require("../utils/token");
const { ID_PREFIX, generateUniqueId } = require("../utils/generateId");
const { validateSignup, validateLogin } = require("../validators/authValidator");

const BCRYPT_ROUNDS = 10;

// ==========================================
// Serializer
// ==========================================
//
// Single source of truth for the public shape of a user, previously built by
// hand in both signup and login.

const toPublicUser = (user) => ({
    _id: user._id,
    sheildId: user.sheildId,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    guardianIds: user.guardianIds,
    isVerified: user.isVerified
});

// ==========================================
// User Signup
// ==========================================

const signup = asyncHandler(async (req, res) => {

    const { fullName, email, phone, password } = validateSignup(req.body);

    // Pre-check for a friendly message. The unique indexes remain the real
    // guarantee: a race here surfaces as E11000 and is mapped to a 409 by the
    // central error handler.
    const existingUser = await User.exists({ $or: [{ email }, { phone }] });

    if (existingUser) {
        throw ApiError.conflict("User already exists");
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const sheildId = await generateUniqueId(User, "sheildId", ID_PREFIX.USER);

    const newUser = await User.create({
        sheildId,
        fullName,
        email,
        phone,
        password: hashedPassword
    });

    return sendSuccess(res, {
        status: 201,
        message: "Signup Successful",
        data: {
            user: {
                ...toPublicUser(newUser),
                createdAt: newUser.createdAt
            }
        }
    });
});

// ==========================================
// User Login
// ==========================================

const login = asyncHandler(async (req, res) => {

    const { email, password } = validateLogin(req.body);

    // password is select:false on the schema, so it must be requested.
    const user = await User.findOne({ email }).select("+password");

    // Security: an unknown email and a wrong password return the SAME error.
    // Previously these were 404 "User not found" vs 401 "Invalid password",
    // which allowed an attacker to enumerate registered accounts.
    if (!user || !(await bcrypt.compare(password, user.password))) {
        throw ApiError.unauthorized("Invalid email or password");
    }

    const token = signUserToken(user);

    return sendSuccess(res, {
        message: "Login Successful",
        data: {
            token,
            user: toPublicUser(user)
        }
    });
});

// ==========================================
// Demo Session
// ==========================================
//
// "Try Demo" on the login page skips the registration form, the login form
// and OTP — but everything after that must be the real app, not a parallel
// demo version of it. So this creates a REAL account (a real row in the
// users collection, hashed password and all) with a fictional identity, and
// signs it in exactly like a normal login would. Every page downstream calls
// the same endpoints with the same JWT a real user's browser would send;
// there is nothing left for them to special-case.
//
// A fresh account per click, not one shared demo login, on purpose: two
// judges trying the product at the same time must never collide on "you
// already have an active journey", and every demo run starts from the same
// clean slate a brand-new signup would.

const demoLogin = asyncHandler(async (req, res) => {

    // Random 10-digit phone and a high-entropy email. Both are covered by the
    // schema's unique index, so on the astronomically unlikely collision this
    // fails the same way a real signup race does — E11000, mapped to a 409 by
    // the central error handler — rather than needing its own retry loop.
    const phone = `9${String(crypto.randomInt(0, 1_000_000_000)).padStart(9, "0")}`;
    const email = `demo.${crypto.randomBytes(6).toString("hex")}@sheild.app`;

    // Never used to sign in again — the token below is the only credential
    // that matters — but still hashed like any other password so the account
    // is a normal row in every other respect.
    const password = crypto.randomBytes(24).toString("hex");
    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const sheildId = await generateUniqueId(User, "sheildId", ID_PREFIX.USER);

    const demoUser = await User.create({
        sheildId,
        fullName: "Aanya Sharma",
        email,
        phone,
        password: hashedPassword,
        isDemo: true
    });

    const token = signUserToken(demoUser, { demo: true });

    return sendSuccess(res, {
        status: 201,
        message: "Demo session started",
        data: {
            token,
            user: toPublicUser(demoUser)
        }
    });
});

module.exports = {
    signup,
    login,
    demoLogin,
    toPublicUser
};
