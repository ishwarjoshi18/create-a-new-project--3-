const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { mapsLimiter, directionsLimiter } = require("../middleware/rateLimiter");

const {
    geocode,
    reverse,
    directions,
    weather
} = require("../controllers/mapsController");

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

// Live rerouting: routes from wherever the traveller actually is to the
// destination. Read-only — it writes nothing to the Journey. Its own limiter,
// because a Directions call with alternatives is the priciest Maps request the
// app makes and this one fires from a GPS loop rather than a button press.
router.get("/directions", authMiddleware, directionsLimiter, directions);

// Current conditions at a point. Open-Meteo — free, keyless, and already
// cached server-side — so this is the geocoding limiter rather than the AI one.
router.get("/weather", authMiddleware, mapsLimiter, weather);

module.exports = router;
