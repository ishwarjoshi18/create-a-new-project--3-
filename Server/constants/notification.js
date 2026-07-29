// Notification vocabulary.
//
// One list imported by the model, the service, the scheduler and the
// validators, so a type string can never drift between the place that writes
// it and the place that queries it. The frontend mirrors these in
// lib/types.ts.

// ==========================================
// Types
// ==========================================
//
// What the notification is about. Drives the icon and the filter chips on the
// notification screen.

const NOTIFICATION_TYPES = {
    // Emergency
    SOS_ALERT: "sos-alert",
    SOS_RESOLVED: "sos-resolved",

    // Journey lifecycle
    JOURNEY_STARTED: "journey-started",
    JOURNEY_ENDED: "journey-ended",
    SAFE_ARRIVAL: "safe-arrival",

    // Scheduler-driven
    SAFETY_CHECK: "safety-check",
    ARRIVAL_REMINDER: "arrival-reminder",
    MISSED_CHECKIN: "missed-checkin",

    // Circle
    GUARDIAN_ALERT: "guardian-alert",
    SYSTEM: "system"
};

const NOTIFICATION_TYPE_VALUES = Object.values(NOTIFICATION_TYPES);

// ==========================================
// Read state
// ==========================================

const NOTIFICATION_STATUS = {
    UNREAD: "unread",
    READ: "read"
};

const NOTIFICATION_STATUS_VALUES = Object.values(NOTIFICATION_STATUS);

// ==========================================
// Audience
// ==========================================
//
// Who the row is addressed to. A single SOS produces one row per guardian plus
// one for the traveller's own record, and the two feeds must not bleed into
// each other — GET /notifications/user and /notifications/guardian filter on
// this alongside the owner id.

const NOTIFICATION_AUDIENCE = {
    USER: "user",
    GUARDIAN: "guardian"
};

const NOTIFICATION_AUDIENCE_VALUES = Object.values(NOTIFICATION_AUDIENCE);

// ==========================================
// Severity
// ==========================================
//
// Matches ALERT_SEVERITIES in realtime/events.js and NotificationTone on the
// client, so one value styles the toast, the row and the push.

const NOTIFICATION_SEVERITY = {
    INFO: "info",
    SUCCESS: "success",
    WARNING: "warning",
    DANGER: "danger"
};

const NOTIFICATION_SEVERITY_VALUES = Object.values(NOTIFICATION_SEVERITY);

// ==========================================
// Categories
// ==========================================
//
// Mirrors ALERT_CATEGORIES so a stored notification and a live socket alert
// land in the same filter chip on the client.

const NOTIFICATION_CATEGORIES = [
    "journey",
    "guardian",
    "ai",
    "navigation",
    "emergency",
    "weather"
];

// Default category per type, so callers only pass a type.
const TYPE_CATEGORY = {
    [NOTIFICATION_TYPES.SOS_ALERT]: "emergency",
    [NOTIFICATION_TYPES.SOS_RESOLVED]: "emergency",
    [NOTIFICATION_TYPES.JOURNEY_STARTED]: "journey",
    [NOTIFICATION_TYPES.JOURNEY_ENDED]: "journey",
    [NOTIFICATION_TYPES.SAFE_ARRIVAL]: "journey",
    [NOTIFICATION_TYPES.SAFETY_CHECK]: "journey",
    [NOTIFICATION_TYPES.ARRIVAL_REMINDER]: "journey",
    [NOTIFICATION_TYPES.MISSED_CHECKIN]: "guardian",
    [NOTIFICATION_TYPES.GUARDIAN_ALERT]: "guardian",
    [NOTIFICATION_TYPES.SYSTEM]: "journey"
};

const TYPE_SEVERITY = {
    [NOTIFICATION_TYPES.SOS_ALERT]: NOTIFICATION_SEVERITY.DANGER,
    [NOTIFICATION_TYPES.SOS_RESOLVED]: NOTIFICATION_SEVERITY.SUCCESS,
    [NOTIFICATION_TYPES.JOURNEY_STARTED]: NOTIFICATION_SEVERITY.INFO,
    [NOTIFICATION_TYPES.JOURNEY_ENDED]: NOTIFICATION_SEVERITY.INFO,
    [NOTIFICATION_TYPES.SAFE_ARRIVAL]: NOTIFICATION_SEVERITY.SUCCESS,
    [NOTIFICATION_TYPES.SAFETY_CHECK]: NOTIFICATION_SEVERITY.INFO,
    [NOTIFICATION_TYPES.ARRIVAL_REMINDER]: NOTIFICATION_SEVERITY.WARNING,
    [NOTIFICATION_TYPES.MISSED_CHECKIN]: NOTIFICATION_SEVERITY.DANGER,
    [NOTIFICATION_TYPES.GUARDIAN_ALERT]: NOTIFICATION_SEVERITY.WARNING,
    [NOTIFICATION_TYPES.SYSTEM]: NOTIFICATION_SEVERITY.INFO
};

// ==========================================
// Action buttons
// ==========================================
//
// Rendered as buttons on the notification row and as FCM notification actions.
// The client maps an action id to an API call; the server only stores it.

const NOTIFICATION_ACTIONS = {
    CONFIRM_SAFE: "confirm-safe",
    CONFIRM_ARRIVAL: "confirm-arrival",
    TRIGGER_SOS: "trigger-sos",
    VIEW_LOCATION: "view-location"
};

// ==========================================
// Reminder timing
// ==========================================
//
// Read by the scheduler. Overridable by env so a demo can run the whole cycle
// in a couple of minutes instead of twenty.

// Reads a positive number from the environment, falling back when it is unset,
// zero, negative or not a number — any of which would otherwise turn a timing
// rule into "fire constantly" or "never fire".
const positive = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const REMINDER_INTERVAL_MINUTES = positive(process.env.SAFETY_CHECK_INTERVAL_MINUTES, 10);

// Two ignored check-ins (20 minutes at the default interval) escalates to the
// guardian circle.
const MISSED_ESCALATION_MINUTES = positive(process.env.MISSED_CHECKIN_MINUTES, 20);

// How long after the estimated arrival time the "you haven't confirmed" nudge
// fires. A short grace period avoids firing while the user is still parking.
const ETA_GRACE_MINUTES = positive(process.env.ETA_GRACE_MINUTES, 5);

// Stops an unattended journey generating reminders forever.
const MAX_REMINDERS_PER_JOURNEY = 24;

// Journeys older than this are treated as ABANDONED and skipped by the
// scheduler entirely.
//
// Nothing currently closes a journey the user simply walked away from, so the
// collection accumulates ones left Active for days. Without this cap the first
// sweep after deploy would escalate every one of them to its guardian circle
// at once — and a journey that started three days ago is a forgotten tab, not
// a person in danger. Real journeys finish in hours; 12 is generous for any of
// them and short enough that stale rows never alarm anybody.
const MAX_JOURNEY_AGE_HOURS = positive(process.env.MAX_JOURNEY_AGE_HOURS, 12);

module.exports = {
    NOTIFICATION_TYPES,
    NOTIFICATION_TYPE_VALUES,
    NOTIFICATION_STATUS,
    NOTIFICATION_STATUS_VALUES,
    NOTIFICATION_AUDIENCE,
    NOTIFICATION_AUDIENCE_VALUES,
    NOTIFICATION_SEVERITY,
    NOTIFICATION_SEVERITY_VALUES,
    NOTIFICATION_CATEGORIES,
    NOTIFICATION_ACTIONS,
    TYPE_CATEGORY,
    TYPE_SEVERITY,
    REMINDER_INTERVAL_MINUTES,
    MISSED_ESCALATION_MINUTES,
    ETA_GRACE_MINUTES,
    MAX_REMINDERS_PER_JOURNEY,
    MAX_JOURNEY_AGE_HOURS
};
