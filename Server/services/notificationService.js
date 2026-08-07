// Notification orchestration.
//
// The single place that turns "something happened" into a durable row, an
// instant in-app update and an OS push. Controllers and the scheduler call the
// intent-shaped helpers at the bottom (notifySosAlert, notifySafetyCheck, ...)
// rather than assembling notifications themselves, so the wording of an SOS
// lives in exactly one place.
//
// Delivery is layered, strongest guarantee first:
//
//   1. MongoDB   — the record. Written before anything else, so an alert is
//                  never lost to a failed push.
//   2. Socket.IO — instant update for a client that is currently open.
//   3. FCM       — reaches a device whose app is closed.
//
// Layers 2 and 3 are best-effort: neither can fail a caller. An SOS must be
// recorded and answered even if every push provider is down.

const Guardian = require("../models/Guardian");
const Notification = require("../models/Notification");
const User = require("../models/User");

const pushService = require("./pushService");
const channels = require("./notification/channels");

const { emitToUser, SERVER_EVENTS } = require("../realtime");

const {
    NOTIFICATION_TYPES,
    NOTIFICATION_AUDIENCE,
    NOTIFICATION_ACTIONS,
    TYPE_CATEGORY,
    TYPE_SEVERITY,
    NOTIFICATION_STATUS,
    REMINDER_INTERVAL_MINUTES
} = require("../constants/notification");

// ==========================================
// Core writer
// ==========================================

/**
 * Writes one notification row and attempts delivery.
 *
 * Never throws — a notification failing must not roll back the thing it is
 * reporting on. Returns the saved row (client shape), or null if even the
 * write failed.
 */
const createNotification = async ({
    userId,
    guardianId = null,
    journeyId = null,
    audience = NOTIFICATION_AUDIENCE.USER,
    type,
    title,
    message,
    category,
    severity,
    actions = [],
    data = {},
    // The room to broadcast the live update into. Omitted for a notification
    // that has no socket audience.
    sheildId = null,
    push = true,
    // Which delivery channels to use. Defaults to in-app + FCM, which is
    // exactly what happened before the abstraction existed.
    channelNames = channels.DEFAULT_CHANNELS
}) => {

    try {

        const notification = await Notification.create({
            userId,
            guardianId,
            journeyId,
            audience,
            type,
            title,
            message,
            category: category || TYPE_CATEGORY[type] || "journey",
            severity: severity || TYPE_SEVERITY[type] || "info",
            actions,
            data
        });

        const client = Notification.toClient(notification);

        // ------------------------------------------
        // Live update
        // ------------------------------------------
        //
        // The room carries the traveller and every guardian, so the payload
        // names its intended recipient and the client ignores rows addressed
        // to somebody else.

        if (sheildId) {
            emitToUser(sheildId, SERVER_EVENTS.NOTIFICATION, {
                notification: client,
                audience,
                guardianId: guardianId ? String(guardianId) : null
            });
        }

        // ------------------------------------------
        // Push
        // ------------------------------------------

        if (push) {

            // Routed through the channel abstraction (Module 6) rather than
            // calling pushService directly. Behaviour is unchanged — the
            // default channel set is in-app + FCM, exactly what happened
            // before — but adding a channel is now a registry entry instead of
            // an edit to this function.
            const { results } = await channels.dispatch(
                {
                    audience,
                    userId,
                    guardianId,
                    title,
                    body: message,
                    severity: client.severity,
                    actions,
                    data: { ...data, notificationId: client._id, type }
                },
                channelNames,
            );

            const fcm = results.fcm || {};

            // Recorded so an undelivered alert is diagnosable later. Updated
            // directly rather than via .save() to avoid a second full write.
            await Notification.updateOne(
                { _id: notification._id },
                {
                    $set: {
                        pushSent: !!fcm.ok,
                        pushSentAt: fcm.ok ? new Date() : undefined,
                        pushError: fcm.ok ? undefined : (fcm.reason || ""),
                        // Full per-channel outcome, so "why did this not
                        // arrive" is answerable from the row itself.
                        deliveryReport: Object.entries(results).map(([name, r]) => ({
                            channel: name,
                            ok: !!r.ok,
                            skipped: !!r.skipped,
                            reason: String(r.reason || "").slice(0, 200)
                        }))
                    }
                }
            );
        }

        return client;

    } catch (error) {

        console.error("⚠️  Notification create failed:", error.message);

        return null;
    }
};

// ==========================================
// Fan-out
// ==========================================

/**
 * Sends the same notification to every guardian in a user's circle, one row
 * each, in parallel.
 *
 * Returns the rows that were written. A circle with no guardians returns [] —
 * that is a normal state, not an error.
 */
const notifyGuardians = async (userId, payload, { sheildId = null } = {}) => {

    const guardians = await Guardian.find({ linkedUser: userId })
        .select("_id guardianId guardianName")
        .lean();

    if (!guardians.length) return [];

    const rows = await Promise.all(
        guardians.map((guardian) =>
            createNotification({
                ...payload,
                userId,
                guardianId: guardian._id,
                audience: NOTIFICATION_AUDIENCE.GUARDIAN,
                sheildId,
                data: {
                    ...payload.data,
                    guardianId: guardian.guardianId,
                    guardianName: guardian.guardianName
                }
            })
        )
    );

    return rows.filter(Boolean);
};

/** The traveller's own copy. */
const notifyUser = async (userId, payload, { sheildId = null } = {}) =>
    createNotification({
        ...payload,
        userId,
        guardianId: null,
        audience: NOTIFICATION_AUDIENCE.USER,
        sheildId
    });

// ==========================================
// Shared context
// ==========================================
//
// Every intent helper needs the user's name and SHEild ID. Resolved once here
// so callers can pass either a full user document or just an id.

const resolveUser = async (userOrId) => {

    if (!userOrId) return null;

    if (typeof userOrId === "object" && userOrId.sheildId && userOrId.fullName) {
        return userOrId;
    }

    const id = typeof userOrId === "object" ? userOrId._id : userOrId;

    return User.findById(id).select("_id fullName sheildId").lean();
};

// Coordinates and journey id, flattened into the string map FCM requires and
// the client uses to deep-link straight to the live map.
const locationData = (journey) => {

    if (!journey) return {};

    const point = journey.currentLocation || journey.startLocation || {};

    return {
        journeyId: String(journey._id),
        latitude: point.latitude != null ? String(point.latitude) : "",
        longitude: point.longitude != null ? String(point.longitude) : "",
        address: point.address || "",
        destination: journey.destination?.address || ""
    };
};

// ==========================================
// 1. Guardian SOS alert
// ==========================================
//
// The most important path in the product. Every guardian gets a row and a
// high-priority push; the traveller gets their own confirmation copy so the
// inbox records that the alert went out.

// `notifyGuardians` (the option, not the helper below) defaults true and is
// only ever passed false by a demo account's SOS trigger — see
// journeyController.triggerSOS. Everything else about the alert (the DB row,
// the traveller's own copy, the socket emit) is unaffected; only the fan-out
// that would reach an outside guardian's device is skipped.
const notifySosAlert = async (userOrId, journey, { notifyGuardians: shouldAlertGuardians = true } = {}) => {

    const user = await resolveUser(userOrId);

    if (!user) return { guardians: [], user: null };

    const data = {
        ...locationData(journey),
        sheildId: user.sheildId,
        userName: user.fullName,
        link: `/guardian/portal?journey=${journey?._id || ""}`
    };

    const guardians = shouldAlertGuardians
        ? await notifyGuardians(
            user._id,
            {
                journeyId: journey?._id || null,
                type: NOTIFICATION_TYPES.SOS_ALERT,
                title: "🚨 SOS Alert",
                message: `${user.fullName} needs immediate help. Tap to view live location.`,
                actions: [
                    {
                        action: NOTIFICATION_ACTIONS.VIEW_LOCATION,
                        label: "View live location",
                        style: "danger"
                    }
                ],
                data
            },
            { sheildId: user.sheildId }
        )
        : [];

    const own = await notifyUser(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.SOS_ALERT,
            title: "🚨 SOS Alert sent",
            message: guardians.length
                ? `${guardians.length} guardian${guardians.length === 1 ? "" : "s"} alerted with your live location.`
                : "SOS recorded. No guardians are registered to your circle yet.",
            // No push to the person who just pressed the button — their own
            // device is in their hand and already showing the SOS screen.
            push: false,
            data
        },
        { sheildId: user.sheildId }
    );

    return { guardians, user: own };
};

// ==========================================
// 2. SOS resolved
// ==========================================

const notifySosResolved = async (userOrId, journey, { notifyGuardians: shouldAlertGuardians = true } = {}) => {

    const user = await resolveUser(userOrId);

    if (!user) return [];

    // Symmetric with notifySosAlert: a demo emergency that never reached a
    // real guardian must not send them a "resolved" notification either.
    if (!shouldAlertGuardians) return [];

    return notifyGuardians(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.SOS_RESOLVED,
            title: "✅ Emergency resolved",
            message: `${user.fullName} has confirmed they are safe.`,
            data: { ...locationData(journey), userName: user.fullName, sheildId: user.sheildId }
        },
        { sheildId: user.sheildId }
    );
};

// ==========================================
// 3. Journey started
// ==========================================

const notifyJourneyStarted = async (userOrId, journey) => {

    const user = await resolveUser(userOrId);

    if (!user) return [];

    return notifyGuardians(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.JOURNEY_STARTED,
            title: "Journey started",
            message: `${user.fullName} started a journey to ${journey?.destination?.address || "their destination"}.`,
            actions: [
                {
                    action: NOTIFICATION_ACTIONS.VIEW_LOCATION,
                    label: "Follow live",
                    style: "primary"
                }
            ],
            data: { ...locationData(journey), userName: user.fullName, sheildId: user.sheildId }
        },
        { sheildId: user.sheildId }
    );
};

// ==========================================
// 4. Safe arrival
// ==========================================

const notifySafeArrival = async (userOrId, journey) => {

    const user = await resolveUser(userOrId);

    if (!user) return [];

    return notifyGuardians(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.SAFE_ARRIVAL,
            title: "✅ Arrived safely",
            message: `${user.fullName} confirmed a safe arrival at ${journey?.destination?.address || "their destination"}.`,
            data: { ...locationData(journey), userName: user.fullName, sheildId: user.sheildId }
        },
        { sheildId: user.sheildId }
    );
};

// ==========================================
// 5. Safety check-in ("Are you safe?")
// ==========================================
//
// Raised by the scheduler every REMINDER_INTERVAL_MINUTES while a journey is
// active. Goes to the traveller only — a guardian does not need to see every
// routine check.

const notifySafetyCheck = async (userOrId, journey) => {

    const user = await resolveUser(userOrId);

    if (!user) return null;

    return notifyUser(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.SAFETY_CHECK,
            title: "Are you safe?",
            message: `You've been travelling for a while. Let your guardians know you're okay. This check repeats every ${REMINDER_INTERVAL_MINUTES} minutes.`,
            actions: [
                {
                    action: NOTIFICATION_ACTIONS.CONFIRM_SAFE,
                    label: "Yes, I'm Safe",
                    style: "primary"
                },
                {
                    action: NOTIFICATION_ACTIONS.TRIGGER_SOS,
                    label: "Trigger SOS",
                    style: "danger"
                }
            ],
            data: { ...locationData(journey), link: "/live-tracking" }
        },
        { sheildId: user.sheildId }
    );
};

// ==========================================
// 6. Arrival reminder (ETA passed)
// ==========================================

const notifyArrivalReminder = async (userOrId, journey) => {

    const user = await resolveUser(userOrId);

    if (!user) return null;

    return notifyUser(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.ARRIVAL_REMINDER,
            title: "You haven't confirmed your arrival.",
            message: `Your estimated arrival time for the trip to ${journey?.destination?.address || "your destination"} has passed.`,
            actions: [
                {
                    action: NOTIFICATION_ACTIONS.CONFIRM_ARRIVAL,
                    label: "Confirm Safe Arrival",
                    style: "primary"
                },
                {
                    action: NOTIFICATION_ACTIONS.TRIGGER_SOS,
                    label: "Trigger SOS",
                    style: "danger"
                }
            ],
            data: { ...locationData(journey), link: "/live-tracking" }
        },
        { sheildId: user.sheildId }
    );
};

// ==========================================
// 7. Missed check-in escalation
// ==========================================
//
// The traveller ignored safety checks for MISSED_ESCALATION_MINUTES. This is
// the point the circle is told — not an SOS, but the signal a guardian should
// act on.

const notifyMissedCheckin = async (userOrId, journey, { minutesSilent }) => {

    const user = await resolveUser(userOrId);

    if (!user) return [];

    const data = {
        ...locationData(journey),
        userName: user.fullName,
        sheildId: user.sheildId,
        minutesSilent: String(minutesSilent),
        link: `/guardian/portal?journey=${journey?._id || ""}`
    };

    const guardians = await notifyGuardians(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.MISSED_CHECKIN,
            title: "⚠️ No response from " + user.fullName,
            message: `${user.fullName} hasn't confirmed they're safe for ${minutesSilent} minutes. Tap to view their live location.`,
            actions: [
                {
                    action: NOTIFICATION_ACTIONS.VIEW_LOCATION,
                    label: "View live location",
                    style: "danger"
                }
            ],
            data
        },
        { sheildId: user.sheildId }
    );

    // The traveller is told their circle was contacted, so the escalation is
    // never silent from their side either.
    await notifyUser(
        user._id,
        {
            journeyId: journey?._id || null,
            type: NOTIFICATION_TYPES.MISSED_CHECKIN,
            title: "Guardians notified",
            message: `You didn't respond for ${minutesSilent} minutes, so your guardian circle has been alerted.`,
            actions: [
                {
                    action: NOTIFICATION_ACTIONS.CONFIRM_SAFE,
                    label: "Yes, I'm Safe",
                    style: "primary"
                },
                {
                    action: NOTIFICATION_ACTIONS.TRIGGER_SOS,
                    label: "Trigger SOS",
                    style: "danger"
                }
            ],
            data
        },
        { sheildId: user.sheildId }
    );

    return guardians;
};

// ==========================================
// Read state
// ==========================================

const markRead = async (filter) => {

    const now = new Date();

    return Notification.updateMany(
        { ...filter, status: NOTIFICATION_STATUS.UNREAD },
        { $set: { status: NOTIFICATION_STATUS.READ, readAt: now } }
    );
};

module.exports = {
    createNotification,
    notifyUser,
    notifyGuardians,
    notifySosAlert,
    notifySosResolved,
    notifyJourneyStarted,
    notifySafeArrival,
    notifySafetyCheck,
    notifyArrivalReminder,
    notifyMissedCheckin,
    markRead
};
