// Journey timeline vocabulary.
//
// One list imported by the model, the service, the validators and the socket
// layer. The frontend mirrors these in lib/timeline.ts.

// ==========================================
// Event types
// ==========================================

const TIMELINE_EVENTS = {
    JOURNEY_CREATED: "journey-created",
    JOURNEY_STARTED: "journey-started",
    ROUTE_SELECTED: "route-selected",
    GUARDIAN_CONNECTED: "guardian-connected",
    CHECKPOINT_REACHED: "checkpoint-reached",
    DEVIATION_DETECTED: "deviation-detected",
    RISK_INCREASED: "risk-increased",
    AI_WARNING: "ai-warning",
    GUARDIAN_VIEWED: "guardian-viewed",
    SOS_TRIGGERED: "sos-triggered",
    GUARDIAN_ACKNOWLEDGED: "guardian-acknowledged",
    EMERGENCY_RESOLVED: "emergency-resolved",
    SAFE_ARRIVAL: "safe-arrival",
    JOURNEY_COMPLETED: "journey-completed",
    INCIDENT_REPORTED: "incident-reported"
};

const TIMELINE_EVENT_VALUES = Object.values(TIMELINE_EVENTS);

// ==========================================
// Severity
// ==========================================
//
// Matches NOTIFICATION_SEVERITY and ALERT_SEVERITIES, so one value styles a
// timeline row, a toast and a push.

const TIMELINE_SEVERITY = {
    INFO: "info",
    SUCCESS: "success",
    WARNING: "warning",
    DANGER: "danger"
};

const TIMELINE_SEVERITY_VALUES = Object.values(TIMELINE_SEVERITY);

// ==========================================
// Presentation defaults
// ==========================================
//
// Icon names are lucide-react identifiers. Stored server-side rather than
// mapped on the client so a timeline exported to PDF, or read by a future
// non-React client, carries its own presentation.

const EVENT_META = {
    [TIMELINE_EVENTS.JOURNEY_CREATED]: {
        icon: "FilePlus2",
        title: "Journey created",
        severity: TIMELINE_SEVERITY.INFO
    },
    [TIMELINE_EVENTS.JOURNEY_STARTED]: {
        icon: "Navigation",
        title: "Journey started",
        severity: TIMELINE_SEVERITY.SUCCESS
    },
    [TIMELINE_EVENTS.ROUTE_SELECTED]: {
        icon: "Route",
        title: "Route selected",
        severity: TIMELINE_SEVERITY.INFO
    },
    [TIMELINE_EVENTS.GUARDIAN_CONNECTED]: {
        icon: "UserCheck",
        title: "Guardian connected",
        severity: TIMELINE_SEVERITY.SUCCESS
    },
    [TIMELINE_EVENTS.CHECKPOINT_REACHED]: {
        icon: "Flag",
        title: "Checkpoint reached",
        severity: TIMELINE_SEVERITY.INFO
    },
    [TIMELINE_EVENTS.DEVIATION_DETECTED]: {
        icon: "GitBranch",
        title: "Route deviation detected",
        severity: TIMELINE_SEVERITY.WARNING
    },
    [TIMELINE_EVENTS.RISK_INCREASED]: {
        icon: "TrendingUp",
        title: "Risk level increased",
        severity: TIMELINE_SEVERITY.WARNING
    },
    [TIMELINE_EVENTS.AI_WARNING]: {
        icon: "Sparkles",
        title: "AI safety warning",
        severity: TIMELINE_SEVERITY.WARNING
    },
    [TIMELINE_EVENTS.GUARDIAN_VIEWED]: {
        icon: "Eye",
        title: "Guardian viewed journey",
        severity: TIMELINE_SEVERITY.INFO
    },
    [TIMELINE_EVENTS.SOS_TRIGGERED]: {
        icon: "Siren",
        title: "SOS triggered",
        severity: TIMELINE_SEVERITY.DANGER
    },
    [TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED]: {
        icon: "ShieldCheck",
        title: "Guardian acknowledged SOS",
        severity: TIMELINE_SEVERITY.SUCCESS
    },
    [TIMELINE_EVENTS.EMERGENCY_RESOLVED]: {
        icon: "HeartPulse",
        title: "Emergency resolved",
        severity: TIMELINE_SEVERITY.SUCCESS
    },
    [TIMELINE_EVENTS.SAFE_ARRIVAL]: {
        icon: "CheckCircle2",
        title: "Safe arrival confirmed",
        severity: TIMELINE_SEVERITY.SUCCESS
    },
    [TIMELINE_EVENTS.JOURNEY_COMPLETED]: {
        icon: "Flag",
        title: "Journey completed",
        severity: TIMELINE_SEVERITY.INFO
    },
    [TIMELINE_EVENTS.INCIDENT_REPORTED]: {
        icon: "AlertTriangle",
        title: "Incident reported",
        severity: TIMELINE_SEVERITY.WARNING
    }
};

// ==========================================
// Client-reportable events
// ==========================================
//
// Only these may be posted by a client. Everything else is written by the
// server at the moment the thing actually happens.
//
// This is the security boundary of the whole module: without it a client could
// POST a "sos-triggered" or "guardian-acknowledged" row and fabricate an
// emergency record that the summary, the analytics and the exported PDF would
// all then report as fact. These five are the events only the device can
// observe — GPS deviation, passing a waypoint, a locally computed risk change.

const CLIENT_REPORTABLE_EVENTS = [
    TIMELINE_EVENTS.CHECKPOINT_REACHED,
    TIMELINE_EVENTS.DEVIATION_DETECTED,
    TIMELINE_EVENTS.RISK_INCREASED,
    TIMELINE_EVENTS.AI_WARNING,
    TIMELINE_EVENTS.ROUTE_SELECTED
];

// ==========================================
// Counting groups
// ==========================================
//
// Used by the journey summary to turn a timeline into statistics, so "AI
// alerts: 3" always means the same three rows the timeline shows.

const AI_ALERT_EVENTS = [
    TIMELINE_EVENTS.AI_WARNING,
    TIMELINE_EVENTS.RISK_INCREASED
];

const GUARDIAN_ACTIVITY_EVENTS = [
    TIMELINE_EVENTS.GUARDIAN_CONNECTED,
    TIMELINE_EVENTS.GUARDIAN_VIEWED,
    TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED
];

// A client reporting the same deviation on every GPS tick would flood the
// timeline. Repeats of the same type within this window are dropped.
const DEDUPE_WINDOW_MS = 60 * 1000;

module.exports = {
    TIMELINE_EVENTS,
    TIMELINE_EVENT_VALUES,
    TIMELINE_SEVERITY,
    TIMELINE_SEVERITY_VALUES,
    EVENT_META,
    CLIENT_REPORTABLE_EVENTS,
    AI_ALERT_EVENTS,
    GUARDIAN_ACTIVITY_EVENTS,
    DEDUPE_WINDOW_MS
};
