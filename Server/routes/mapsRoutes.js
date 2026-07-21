const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { mapsLimiter } = require("../middleware/rateLimiter");

const { geocode, reverse } = require("../controllers/mapsController");

// ==========================================
// Maps Routes
// ==========================================
//
// Authenticated so the geocoding quota (which is billed) can only be spent by
// signed-in users, and so the API key stays server-side.

// Address -> coordinates
router.get("/geocode", authMiddleware, mapsLimiter, geocode);

// Coordinates -> address
router.get("/reverse-geocode", authMiddleware, mapsLimiter, reverse);

module.exports = router;
