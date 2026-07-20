const express = require("express");

const router = express.Router();

const { signup, login } = require("../controllers/authController");

// ==========================================
// Authentication Routes
// ==========================================
//
// TODO(security): add rate limiting (e.g. express-rate-limit) to /login and
// /signup. Both are currently unthrottled and open to credential stuffing.

// User Registration
router.post("/signup", signup);

// User Login
router.post("/login", login);

module.exports = router;
