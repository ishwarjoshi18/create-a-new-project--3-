const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const {
    geocodeAddress,
    reverseGeocode,
    getRouteDetails,
    isMapsConfigured
} = require("../services/mapServices");
const { getCurrentWeather } = require("../services/weatherService");
const { normalizeText } = require("../validators/rules");

// ==========================================
// Maps Controllers
// ==========================================
//
// Thin proxies over the Google Maps geocoding APIs. They exist so the
// frontend can resolve addresses without GOOGLE_MAPS_API_KEY ever reaching
// the browser, where it could be extracted and abused.

const MAX_ADDRESS_LENGTH = 300;

// ==========================================
// Address -> coordinates
// ==========================================

const geocode = asyncHandler(async (req, res) => {

    const address = normalizeText(req.query?.address);

    if (!address) {
        throw ApiError.badRequest("An address is required");
    }

    if (address.length > MAX_ADDRESS_LENGTH) {
        throw ApiError.badRequest(
            `Address must be under ${MAX_ADDRESS_LENGTH} characters`
        );
    }

    const location = await geocodeAddress(address);

    if (!location) {
        throw ApiError.notFound(
            `Couldn't find "${address}". Try a more specific place.`
        );
    }

    return sendSuccess(res, { data: { location } });
});

// ==========================================
// Coordinates -> address
// ==========================================

const reverse = asyncHandler(async (req, res) => {

    const latitude = Number(req.query?.lat);
    const longitude = Number(req.query?.lng);

    if (
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        throw ApiError.badRequest("Valid lat and lng query parameters are required");
    }

    const location = await reverseGeocode(latitude, longitude);

    // Falling back to raw coordinates keeps the journey flow usable when an
    // address simply has no street-level match (open water, remote areas).
    return sendSuccess(res, {
        data: {
            location: location || {
                latitude,
                longitude,
                address: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
            }
        }
    });
});

// ==========================================
// Directions (rerouting)
// ==========================================
//
// Additive, and deliberately read-only: it recomputes routes between two live
// points and returns them. It touches no Journey document, so a reroute can
// never rewrite the record a guardian is watching or the route the journey was
// scored against — the client swaps which line it navigates and says so.
//
// This exists because a traveller who leaves the planned route had no way back:
// the alternatives stored at journey start all begin at the ORIGINAL origin, so
// none of them describe how to get from where she actually is to where she is
// going. Reusing getRouteDetails means the shape is byte-for-byte the same as
// journey.alternativeRoutes, so the navigation UI needs no second code path.

const isLat = (value) => Number.isFinite(value) && value >= -90 && value <= 90;
const isLng = (value) => Number.isFinite(value) && value >= -180 && value <= 180;

const directions = asyncHandler(async (req, res) => {

    const originLat = Number(req.query?.originLat);
    const originLng = Number(req.query?.originLng);
    const destLat = Number(req.query?.destLat);
    const destLng = Number(req.query?.destLng);

    if (!isLat(originLat) || !isLng(originLng)) {
        throw ApiError.badRequest("Valid originLat and originLng are required");
    }

    if (!isLat(destLat) || !isLng(destLng)) {
        throw ApiError.badRequest("Valid destLat and destLng are required");
    }

    // Without a key the Maps layer is inert by design and returns []. Saying so
    // lets the client keep navigating the original route and explain why,
    // instead of showing an empty route list that reads as "no way there".
    if (!isMapsConfigured()) {
        return sendSuccess(res, {
            data: { routes: [], mapsConfigured: false }
        });
    }

    const routes = await getRouteDetails(
        { latitude: originLat, longitude: originLng },
        { latitude: destLat, longitude: destLng }
    );

    return sendSuccess(res, { data: { routes, mapsConfigured: true } });
});

// ==========================================
// Weather
// ==========================================
//
// Additive, and a thin exposure of a service the backend already runs.
//
// Weather was only reachable through POST /api/ai/journey-risk, which needs an
// origin AND a destination and is throttled as an AI call. A dashboard that
// wants today's conditions has neither a destination nor any business spending
// the AI budget, and inventing a zero-length journey to get a temperature back
// would be a lie about what was asked.
//
// Open-Meteo needs no key and no billing, and weatherService already caches by
// rounded coordinates for ten minutes, so this costs nothing to serve.

const weather = asyncHandler(async (req, res) => {

    const latitude = Number(req.query?.lat);
    const longitude = Number(req.query?.lng);

    if (!isLat(latitude) || !isLng(longitude)) {
        throw ApiError.badRequest("Valid lat and lng query parameters are required");
    }

    const current = await getCurrentWeather({ latitude, longitude });

    // Null rather than an error: weather is an enrichment, and the client
    // renders "unavailable" instead of failing the screen around it.
    return sendSuccess(res, { data: { weather: current } });
});

module.exports = {
    geocode,
    reverse,
    directions,
    weather
};
