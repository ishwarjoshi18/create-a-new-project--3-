// ==========================================
// Weather (Open-Meteo)
// ==========================================
//
// Open-Meteo is free and needs no API key or billing, so weather is a real
// signal today rather than another disabled integration.
//
// Every failure returns null: weather is an optional enrichment and must
// never block or fail a risk analysis.

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";

const REQUEST_TIMEOUT_MS = 6000;

// WMO weather interpretation codes -> { label, severity 0-3 }
const WEATHER_CODES = {
    0: { label: "Clear sky", severity: 0 },
    1: { label: "Mainly clear", severity: 0 },
    2: { label: "Partly cloudy", severity: 0 },
    3: { label: "Overcast", severity: 1 },
    45: { label: "Fog", severity: 2 },
    48: { label: "Freezing fog", severity: 3 },
    51: { label: "Light drizzle", severity: 1 },
    53: { label: "Drizzle", severity: 1 },
    55: { label: "Heavy drizzle", severity: 2 },
    61: { label: "Light rain", severity: 1 },
    63: { label: "Rain", severity: 2 },
    65: { label: "Heavy rain", severity: 3 },
    71: { label: "Light snow", severity: 2 },
    73: { label: "Snow", severity: 2 },
    75: { label: "Heavy snow", severity: 3 },
    80: { label: "Rain showers", severity: 2 },
    81: { label: "Heavy rain showers", severity: 3 },
    82: { label: "Violent rain showers", severity: 3 },
    95: { label: "Thunderstorm", severity: 3 },
    96: { label: "Thunderstorm with hail", severity: 3 },
    99: { label: "Severe thunderstorm", severity: 3 }
};

const describeCode = (code) =>
    WEATHER_CODES[code] || { label: "Unknown conditions", severity: 0 };

// ==========================================
// Cache
// ==========================================
//
// Risk analysis is re-run every time the user changes travel mode, and the
// weather 200m away five minutes later is the same weather. Keyed on
// coordinates rounded to ~1km.
//
// Bounded: entries are capped and expired ones are dropped on write, so this
// cannot grow without limit in a long-running process.

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

const weatherCache = new Map();

const cacheKey = (location) =>
    `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`;

const readCache = (key) => {

    const entry = weatherCache.get(key);

    if (!entry) return undefined;

    if (Date.now() - entry.at > CACHE_TTL_MS) {
        weatherCache.delete(key);
        return undefined;
    }

    return entry.value;
};

const writeCache = (key, value) => {

    // Drop expired entries before considering the size cap.
    const now = Date.now();
    for (const [k, v] of weatherCache) {
        if (now - v.at > CACHE_TTL_MS) weatherCache.delete(k);
    }

    // Still full: evict the oldest insertion (Map preserves insert order).
    if (weatherCache.size >= CACHE_MAX_ENTRIES) {
        weatherCache.delete(weatherCache.keys().next().value);
    }

    weatherCache.set(key, { at: now, value });
};

const getCurrentWeather = async (location) => {

    if (
        !Number.isFinite(location?.latitude) ||
        !Number.isFinite(location?.longitude)
    ) {
        return null;
    }

    const key = cacheKey(location);
    const cached = readCache(key);

    // `null` is a valid cached value (a previous lookup genuinely failed),
    // so only a cache MISS is undefined.
    if (cached !== undefined) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {

        const url =
            `${OPEN_METEO_URL}?latitude=${location.latitude}` +
            `&longitude=${location.longitude}` +
            "&current=temperature_2m,precipitation,weather_code,wind_speed_10m" +
            "&timezone=auto";

        const response = await fetch(url, { signal: controller.signal });

        if (!response.ok) {
            writeCache(key, null);
            return null;
        }

        const data = await response.json();
        const current = data?.current;

        if (!current) {
            writeCache(key, null);
            return null;
        }

        const { label, severity } = describeCode(current.weather_code);

        const weather = {
            description: label,
            severity,
            temperatureC: current.temperature_2m ?? null,
            precipitationMm: current.precipitation ?? null,
            windSpeedKph: current.wind_speed_10m ?? null
        };

        writeCache(key, weather);

        return weather;

    } catch {
        // Timeout, offline, or malformed payload — weather is optional.
        // Cached as a miss so a broken upstream isn't retried on every call.
        writeCache(key, null);
        return null;

    } finally {
        clearTimeout(timer);
    }
};

module.exports = {
    getCurrentWeather,
    describeCode
};
