const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const { geocodeAddress, reverseGeocode } = require("../services/mapServices");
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

module.exports = {
    geocode,
    reverse
};
