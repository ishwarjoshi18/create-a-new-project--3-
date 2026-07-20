const bcrypt = require("bcryptjs");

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

module.exports = {
    signup,
    login,
    toPublicUser
};
