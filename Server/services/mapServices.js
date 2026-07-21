const { Client } = require("@googlemaps/google-maps-services-js");

const client = new Client({});

const NEARBY_RADIUS_METERS = 3000;

// Places API (New). The legacy Nearby Search endpoint used by the
// @googlemaps client is no longer enabled for current Cloud projects
// ("You're calling a legacy API..."), so nearby lookups go direct to the
// v1 endpoint. Directions still uses the client, which works.
const PLACES_SEARCH_NEARBY_URL =
    "https://places.googleapis.com/v1/places:searchNearby";

// Only the fields we actually store are requested — the New API bills by
// field mask, so asking for less costs less.
const PLACES_FIELD_MASK = [
    "places.displayName",
    "places.formattedAddress",
    "places.location"
].join(",");

const PLACES_MAX_RESULTS = 10;

const REQUEST_TIMEOUT_MS = 8000;

// Google Places type -> field used on the Journey document.
const PLACE_TYPES = {
    police: "policeStations",
    hospital: "hospitals",
    gas_station: "petrolPumps",
    bus_station: "busStops",
    subway_station: "metroStations"
};

const EMPTY_SAFETY_CONTEXT = {
    policeStations: [],
    hospitals: [],
    petrolPumps: [],
    busStops: [],
    metroStations: []
};

// ==========================================
// Configuration Guard
// ==========================================
//
// Without an API key the service stays completely inert and returns empty
// results, so the app behaves exactly as it did while billing was disabled.

const isMapsConfigured = () => Boolean(process.env.GOOGLE_MAPS_API_KEY);

const logMapsFailure = (label, error) => {
    console.error(`⚠️  ${label} failed:`, error?.response?.data?.error_message || error?.message);
};

// ==========================================
// Normalizers
// ==========================================
//
// Maps a Places API (New) result onto the shape stored on a Journey.
// Coordinates are read defensively: a result missing `location` must not throw.

const normalizePlace = (place) => ({
    name: place?.displayName?.text || "",
    address: place?.formattedAddress || "",
    latitude: place?.location?.latitude ?? null,
    longitude: place?.location?.longitude ?? null
});

// ==========================================
// Routes
// ==========================================

// Google returns instructions as HTML ("Turn <b>right</b> onto Main St").
// Rendering that verbatim would either show markup or need dangerouslySetInnerHTML
// on the client, so it is flattened to text here.
const stripHtml = (html) =>
    String(html || "")
        .replace(/<div[^>]*>/gi, " · ")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, " ")
        .trim();

// Only the step fields the navigation UI actually uses. A long urban route can
// carry a hundred steps, and the whole array is stored on the Journey.
const normalizeStep = (step) => ({
    instruction: stripHtml(step?.html_instructions),
    maneuver: step?.maneuver || "",
    distanceMeters: step?.distance?.value ?? 0,
    durationSeconds: step?.duration?.value ?? 0,
    startLat: step?.start_location?.lat ?? null,
    startLng: step?.start_location?.lng ?? null,
    endLat: step?.end_location?.lat ?? null,
    endLng: step?.end_location?.lng ?? null,
    polyline: step?.polyline?.points || ""
});

// Directions caps out well before this; the limit exists so one pathological
// route cannot bloat a document without bound.
const MAX_STEPS = 120;

const getRouteDetails = async (origin, destination) => {

    if (!isMapsConfigured()) return [];

    try {

        const response = await client.directions({
            params: {
                origin: `${origin.latitude},${origin.longitude}`,
                destination: `${destination.latitude},${destination.longitude}`,
                alternatives: true,
                // departure_time is what makes Directions return
                // duration_in_traffic. Without it the API reports free-flow
                // time only, so the ETA ignored congestion entirely.
                departure_time: "now",
                traffic_model: "best_guess",
                key: process.env.GOOGLE_MAPS_API_KEY
            },
            timeout: 8000
        });

        const routes = response?.data?.routes || [];

        return routes.map((route, index) => {

            const leg = route.legs?.[0] || {};

            const durationValue = leg.duration?.value ?? 0;
            const trafficDurationValue = leg.duration_in_traffic?.value ?? 0;

            return {
                routeIndex: index,
                distance: leg.distance?.text || "",
                duration: leg.duration?.text || "",
                distanceValue: leg.distance?.value ?? 0,
                durationValue,

                // Live conditions. Zero means Google did not return a
                // traffic estimate (non-driving mode, or unsupported region),
                // and the client must fall back to the free-flow duration
                // rather than reporting "no delay".
                trafficDuration: leg.duration_in_traffic?.text || "",
                trafficDurationValue,
                // Seconds of delay versus free-flow. Negative values are
                // clamped: "arriving early because of traffic" is noise.
                trafficDelaySeconds:
                    trafficDurationValue && durationValue
                        ? Math.max(0, trafficDurationValue - durationValue)
                        : 0,

                polyline: route.overview_polyline?.points || "",
                startAddress: leg.start_address || "",
                endAddress: leg.end_address || "",
                summary: route.summary || "",

                // Real maneuvers and road names. Turn-by-turn previously had to
                // infer both from the overview polyline's geometry, which
                // cannot know that a bend is a signposted junction or what the
                // road is called.
                steps: (leg.steps || []).slice(0, MAX_STEPS).map(normalizeStep),

                safetyScore: 0,
                riskLevel: "Unknown"
            };
        });

    } catch (error) {

        // A Maps outage must never block a journey from starting.
        logMapsFailure("Directions API", error);

        return [];
    }
};

// ==========================================
// Nearby Places
// ==========================================

const getNearbyPlaces = async (location, type) => {

    if (!isMapsConfigured()) return [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {

        const response = await fetch(PLACES_SEARCH_NEARBY_URL, {
            method: "POST",
            signal: controller.signal,
            headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY,
                "X-Goog-FieldMask": PLACES_FIELD_MASK
            },
            body: JSON.stringify({
                includedTypes: [type],
                maxResultCount: PLACES_MAX_RESULTS,
                locationRestriction: {
                    circle: {
                        center: {
                            latitude: location.latitude,
                            longitude: location.longitude
                        },
                        radius: NEARBY_RADIUS_METERS
                    }
                }
            })
        });

        const data = await response.json().catch(() => null);

        if (!response.ok || data?.error) {
            throw new Error(
                data?.error?.message || `Places API returned ${response.status}`
            );
        }

        return data?.places || [];

    } catch (error) {

        logMapsFailure(`Places API (${type})`, error);

        return [];

    } finally {
        clearTimeout(timer);
    }
};

// ==========================================
// Geocoding
// ==========================================
//
// Proxied through the backend so GOOGLE_MAPS_API_KEY is never shipped to the
// browser. Returns null when the address cannot be resolved.

const geocodeAddress = async (address) => {

    if (!isMapsConfigured()) return null;

    try {

        const response = await client.geocode({
            params: { address, key: process.env.GOOGLE_MAPS_API_KEY },
            timeout: REQUEST_TIMEOUT_MS
        });

        const hit = response?.data?.results?.[0];

        if (!hit) return null;

        return {
            latitude: hit.geometry.location.lat,
            longitude: hit.geometry.location.lng,
            address: hit.formatted_address
        };

    } catch (error) {
        logMapsFailure("Geocoding API", error);
        return null;
    }
};

const reverseGeocode = async (latitude, longitude) => {

    if (!isMapsConfigured()) return null;

    try {

        const response = await client.reverseGeocode({
            params: {
                latlng: `${latitude},${longitude}`,
                key: process.env.GOOGLE_MAPS_API_KEY
            },
            timeout: REQUEST_TIMEOUT_MS
        });

        const hit = response?.data?.results?.[0];

        return hit ? { latitude, longitude, address: hit.formatted_address } : null;

    } catch (error) {
        logMapsFailure("Reverse Geocoding API", error);
        return null;
    }
};

// ==========================================
// Safety Context
// ==========================================
//
// Fetches every nearby category in parallel and returns them already
// normalized for storage on a Journey.

const getSafetyContext = async (location) => {

    if (!isMapsConfigured()) return { ...EMPTY_SAFETY_CONTEXT };

    const types = Object.keys(PLACE_TYPES);

    const results = await Promise.all(
        types.map((type) => getNearbyPlaces(location, type))
    );

    return types.reduce((context, type, index) => {

        context[PLACE_TYPES[type]] = results[index].map(normalizePlace);

        return context;

    }, { ...EMPTY_SAFETY_CONTEXT });
};

module.exports = {
    isMapsConfigured,
    getRouteDetails,
    getNearbyPlaces,
    getSafetyContext,
    geocodeAddress,
    reverseGeocode,
    normalizePlace,
    EMPTY_SAFETY_CONTEXT
};
