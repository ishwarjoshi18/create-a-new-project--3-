// ==========================================
// Geo Helpers
// ==========================================
//
// Used to derive a journey distance when the Google Directions API is
// unavailable (no billing / no API key), so distance statistics still work
// instead of silently recording zero.

const EARTH_RADIUS_METERS = 6371000;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

// Great-circle distance between two coordinates, in metres.
// This is straight-line distance, not road distance: it is a floor, not an
// exact travel distance, and is only used as a fallback.
const haversineDistanceMeters = (from, to) => {

    if (
        !Number.isFinite(from?.latitude) || !Number.isFinite(from?.longitude) ||
        !Number.isFinite(to?.latitude) || !Number.isFinite(to?.longitude)
    ) {
        return 0;
    }

    const deltaLat = toRadians(to.latitude - from.latitude);
    const deltaLng = toRadians(to.longitude - from.longitude);

    const a =
        Math.sin(deltaLat / 2) ** 2 +
        Math.cos(toRadians(from.latitude)) *
        Math.cos(toRadians(to.latitude)) *
        Math.sin(deltaLng / 2) ** 2;

    return Math.round(EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

// ==========================================
// Date Helpers (day-streak arithmetic)
// ==========================================

const startOfDay = (date) => {

    const value = new Date(date);

    value.setHours(0, 0, 0, 0);

    return value;
};

const daysBetween = (from, to) =>
    Math.round((startOfDay(to) - startOfDay(from)) / 86400000);

const daysAgo = (days) => {

    const value = new Date();

    value.setDate(value.getDate() - days);

    return value;
};

module.exports = {
    haversineDistanceMeters,
    startOfDay,
    daysBetween,
    daysAgo
};
