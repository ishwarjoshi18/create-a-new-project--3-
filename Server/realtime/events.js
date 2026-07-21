// Real-time event vocabulary.
//
// One list, imported by both the socket layer and the controllers, so an event
// name can never drift between the place that emits it and the place that
// relays it. The frontend mirrors these strings in lib/realtime.ts.

// ==========================================
// Server -> Client
// ==========================================

const SERVER_EVENTS = {
    // Journey lifecycle
    JOURNEY_STARTED: "journey:started",
    JOURNEY_ENDED: "journey:ended",
    JOURNEY_STATUS: "journey:status",
    JOURNEY_LOCATION: "journey:location",
    JOURNEY_TELEMETRY: "journey:telemetry",
    JOURNEY_SOS: "journey:sos",
    JOURNEY_SAFE_ARRIVAL: "journey:safe-arrival",

    // Guardian presence and acknowledgement
    GUARDIAN_CONNECTED: "guardian:connected",
    GUARDIAN_DISCONNECTED: "guardian:disconnected",
    GUARDIAN_ACKNOWLEDGED: "guardian:acknowledged",
    PRESENCE: "presence",

    // Free-form alerts raised by either side (route deviation, GPS lost,
    // rain, low battery...). Carries its own category and severity.
    ALERT: "alert",

    // Handshake result, so a client knows which rooms it ended up in.
    READY: "realtime:ready"
};

// ==========================================
// Client -> Server
// ==========================================

const CLIENT_EVENTS = {
    LOCATION: "journey:location",
    TELEMETRY: "journey:telemetry",
    ALERT: "alert:raise",
    ACKNOWLEDGE: "guardian:acknowledge",
    PRESENCE_SYNC: "presence:sync"
};

// ==========================================
// Alert Categories
// ==========================================
//
// Mirrors the Notification Center categories on the client.

const ALERT_CATEGORIES = [
    "journey",
    "guardian",
    "ai",
    "navigation",
    "emergency",
    "weather"
];

const ALERT_SEVERITIES = ["info", "success", "warning", "danger"];

module.exports = {
    SERVER_EVENTS,
    CLIENT_EVENTS,
    ALERT_CATEGORIES,
    ALERT_SEVERITIES
};
