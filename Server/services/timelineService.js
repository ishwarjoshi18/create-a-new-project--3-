// Journey timeline recording.
//
// The single writer for JourneyEvent. Controllers call the intent-shaped
// helpers (recordJourneyStarted, recordSos, ...) so the wording of an event
// lives in one place and every row is guaranteed to carry an icon, a severity
// and a title.
//
// Two rules hold throughout, matching notificationService:
//
//   1. Recording never fails the thing it records. An SOS must be raised even
//      if the timeline write fails, so every entry point swallows and logs.
//   2. Live first. Each row is emitted on the journey's socket room the
//      instant it is written, which is what makes the timeline update live
//      without polling.

const JourneyEvent = require("../models/JourneyEvent");

const { emitToUser, SERVER_EVENTS } = require("../realtime");

const {
    TIMELINE_EVENTS,
    EVENT_META,
    DEDUPE_WINDOW_MS
} = require("../constants/timeline");

// ==========================================
// Core writer
// ==========================================

/**
 * Appends one event to a journey's timeline.
 *
 * Never throws. Returns the saved row in client shape, or null.
 */
const record = async ({
    journeyId,
    userId,
    type,
    title,
    description = "",
    severity,
    icon,
    location = null,
    actor = "system",
    actorName = "",
    meta = {},
    at = new Date(),
    sheildId = null,
    // Drops a repeat of the same type inside DEDUPE_WINDOW_MS. On for the
    // client-reported events, which fire off a GPS loop.
    dedupe = false
}) => {

    try {

        if (!journeyId || !userId || !type) return null;

        const preset = EVENT_META[type] || {};

        if (dedupe) {

            const since = new Date(Date.now() - DEDUPE_WINDOW_MS);

            const recent = await JourneyEvent.exists({
                journeyId,
                type,
                at: { $gte: since }
            });

            if (recent) return null;
        }

        // Coerced to strings here rather than at each call site: `meta` is
        // declared as a Map of String, and a number slipped in would be cast
        // silently on write but read back inconsistently.
        const safeMeta = {};
        for (const [key, value] of Object.entries(meta || {})) {
            if (value === undefined || value === null) continue;
            safeMeta[key] = String(value);
        }

        const event = await JourneyEvent.create({
            journeyId,
            userId,
            type,
            title: title || preset.title || type,
            description,
            severity: severity || preset.severity || "info",
            icon: icon || preset.icon || "Circle",
            location: location?.latitude != null ? location : null,
            actor,
            actorName,
            meta: safeMeta,
            at
        });

        const client = JourneyEvent.toClient(event);

        // The room carries the traveller and every guardian; both sides watch
        // the same timeline, so this one emit serves both.
        if (sheildId) {
            emitToUser(sheildId, SERVER_EVENTS.TIMELINE_EVENT, {
                journeyId: String(journeyId),
                event: client
            });
        }

        return client;

    } catch (error) {

        console.error(`⚠️  Timeline record (${type}) failed:`, error.message);

        return null;
    }
};

// ==========================================
// Reading
// ==========================================

const getTimeline = async (journeyId) => {

    const events = await JourneyEvent.find({ journeyId })
        .sort({ at: 1, createdAt: 1 })
        .lean();

    return events.map(JourneyEvent.toClient);
};

// Counts by type for one journey, in a single pass. Used by the summary so
// "3 deviations" and the three rows in the timeline can never disagree.
const countByType = async (journeyId) => {

    const rows = await JourneyEvent.aggregate([
        { $match: { journeyId } },
        { $group: { _id: "$type", count: { $sum: 1 } } }
    ]);

    return rows.reduce((totals, row) => {
        totals[row._id] = row.count;
        return totals;
    }, {});
};

// ==========================================
// Lifecycle helpers
// ==========================================
//
// One per moment the server knows about. Each is a thin wrapper so a caller
// passes facts, not presentation.

const location = (point) =>
    point?.latitude != null
        ? {
            latitude: point.latitude,
            longitude: point.longitude,
            address: point.address || ""
        }
        : null;

const recordJourneyCreated = (journey, { sheildId }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.JOURNEY_CREATED,
        description: `Trip planned from ${journey.startLocation?.address || "your location"} to ${journey.destination?.address || "the destination"}.`,
        location: location(journey.startLocation),
        actor: "user",
        meta: {
            travelMode: journey.travelMode || "",
            distanceMeters: journey.distanceMeters || 0
        },
        at: journey.createdAt || new Date(),
        sheildId
    });

const recordJourneyStarted = (journey, { sheildId }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.JOURNEY_STARTED,
        description: journey.estimatedDuration
            ? `Tracking began. Estimated ${journey.estimatedDuration} to arrive.`
            : "Tracking began.",
        location: location(journey.startLocation),
        actor: "user",
        meta: {
            travelMode: journey.travelMode || "",
            estimatedDuration: journey.estimatedDuration || "",
            expectedArrivalAt: journey.expectedArrivalAt
                ? new Date(journey.expectedArrivalAt).toISOString()
                : ""
        },
        at: journey.startedAt || new Date(),
        sheildId
    });

const recordRouteSelected = (journey, { sheildId, routeLabel, routeIndex }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.ROUTE_SELECTED,
        description: routeLabel
            ? `Travelling ${routeLabel}${journey.routeDistance ? ` · ${journey.routeDistance}` : ""}.`
            : `Route chosen${journey.routeDistance ? ` · ${journey.routeDistance}` : ""}.`,
        actor: "user",
        meta: {
            routeIndex: routeIndex ?? journey.recommendedRoute ?? 0,
            routeLabel: routeLabel || "",
            distance: journey.routeDistance || "",
            duration: journey.estimatedDuration || "",
            safetyScore: journey.safetyScore || 0,
            riskLevel: journey.riskLevel || ""
        },
        sheildId
    });

const recordGuardianConnected = (journey, { sheildId, guardianName, relation }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.GUARDIAN_CONNECTED,
        description: `${guardianName || "A guardian"}${relation ? ` (${relation})` : ""} is now watching this journey.`,
        actor: "guardian",
        actorName: guardianName || "",
        meta: { relation: relation || "" },
        sheildId
    });

const recordGuardianViewed = (journey, { sheildId, guardianName, relation }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.GUARDIAN_VIEWED,
        description: `${guardianName || "A guardian"}${relation ? ` (${relation})` : ""} opened the live journey.`,
        actor: "guardian",
        actorName: guardianName || "",
        meta: { relation: relation || "" },
        sheildId,
        // A guardian's dashboard polls; without this every poll would be a row.
        dedupe: true
    });

const recordSosTriggered = (journey, { sheildId }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.SOS_TRIGGERED,
        description: "Emergency SOS raised. Guardians alerted with live location.",
        location: location(journey.currentLocation),
        actor: "user",
        meta: {
            guardiansAlerted: journey.guardianIds?.length || 0
        },
        at: journey.emergencyTime || new Date(),
        sheildId
    });

const recordGuardianAcknowledged = (journeyId, userId, { sheildId, guardianName, relation }) =>
    record({
        journeyId,
        userId,
        type: TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED,
        description: `${guardianName || "A guardian"}${relation ? ` (${relation})` : ""} acknowledged the alert and is responding.`,
        actor: "guardian",
        actorName: guardianName || "",
        meta: { relation: relation || "" },
        sheildId
    });

const recordEmergencyResolved = (journey, { sheildId }) => {

    // How long the emergency was open. Reported on the row itself because
    // "resolved in 4 minutes" is the single most useful number in a post-
    // incident review, and reconstructing it later needs both timestamps.
    const openedAt = journey.emergencyTime ? new Date(journey.emergencyTime) : null;
    const resolvedAt = journey.emergencyResolvedAt
        ? new Date(journey.emergencyResolvedAt)
        : new Date();

    const seconds = openedAt
        ? Math.max(0, Math.round((resolvedAt - openedAt) / 1000))
        : null;

    return record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.EMERGENCY_RESOLVED,
        description: seconds != null
            ? `Emergency closed after ${formatSeconds(seconds)}.`
            : "Emergency closed.",
        location: location(journey.currentLocation),
        actor: "user",
        meta: { resolvedInSeconds: seconds ?? "" },
        at: resolvedAt,
        sheildId
    });
};

const recordSafeArrival = (journey, { sheildId }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.SAFE_ARRIVAL,
        description: `Arrived safely at ${journey.destination?.address || "the destination"}.`,
        location: location(journey.destination),
        actor: "user",
        meta: {
            durationSeconds: journey.durationSeconds || 0,
            distanceMeters: journey.distanceMeters || 0
        },
        at: journey.safeArrivalTime || new Date(),
        sheildId
    });

const recordJourneyCompleted = (journey, { sheildId }) =>
    record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.JOURNEY_COMPLETED,
        description: `Journey closed after ${formatSeconds(journey.durationSeconds || 0)}.`,
        location: location(journey.currentLocation),
        actor: "user",
        meta: {
            durationSeconds: journey.durationSeconds || 0,
            distanceMeters: journey.distanceMeters || 0,
            safeArrivalConfirmed: !!journey.safeArrivalConfirmed
        },
        at: journey.endedAt || new Date(),
        sheildId
    });

const recordIncidentReported = (journeyId, userId, { sheildId, category, address }) =>
    record({
        journeyId,
        userId,
        type: TIMELINE_EVENTS.INCIDENT_REPORTED,
        description: `${category} reported${address ? ` near ${address}` : ""}.`,
        actor: "user",
        meta: { category },
        sheildId
    });

function formatSeconds(total) {

    if (!total) return "0m";

    const minutes = Math.round(total / 60);

    if (minutes < 1) return `${total}s`;
    if (minutes < 60) return `${minutes}m`;

    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

module.exports = {
    record,
    getTimeline,
    countByType,
    recordJourneyCreated,
    recordJourneyStarted,
    recordRouteSelected,
    recordGuardianConnected,
    recordGuardianViewed,
    recordSosTriggered,
    recordGuardianAcknowledged,
    recordEmergencyResolved,
    recordSafeArrival,
    recordJourneyCompleted,
    recordIncidentReported,
    formatSeconds
};
