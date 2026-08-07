const express = require("express");

const router = express.Router();

const { signup, login, demoLogin } = require("../controllers/authController");
const { loginLimiter, signupLimiter } = require("../middleware/rateLimiter");

// ==========================================
// Authentication Routes
// ==========================================
//
// Throttled per IP. /login only counts FAILED attempts, so someone typing
// their own password correctly is never locked out — the budget is spent by
// guessing. /signup counts every request, because a successful signup is the
// thing being abused when account creation is scripted.

// User Registration
router.post("/signup", signupLimiter, signup);

// User Login
router.post("/login", loginLimiter, login);

// "Try Demo" — creates and signs in to a real, fictional account. Shares
// signup's limiter: it writes a user row exactly like signup does, so it
// deserves the same protection against scripted abuse.
router.post("/demo", signupLimiter, demoLogin);

module.exports = router;
