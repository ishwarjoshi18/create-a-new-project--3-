// Journey reminder sweep.
//
// Runs once a minute against every ACTIVE journey and answers three questions:
//
//   1. Is a safety check due?      -> "Are you safe?" to the traveller
//   2. Has the traveller gone quiet -> escalate to the guardian circle
//   3. Has the ETA passed?          -> "You haven't confirmed your arrival."
//
// Two properties matter more than anything else in here:
//
//   Idempotence — every send is gated on a timestamp stored on the Journey and
//   written back with a CONDITIONAL update. If two instances (or two overlapping
//   ticks) sweep the same journey, exactly one wins the update and only that one
//   sends. Nothing here relies on in-process memory.
//
//   Isolation — one bad journey must not stop the sweep. Every journey is
//   processed independently and its failure is logged, not thrown.

const Journey = require("../models/Journey");

const notificationService = require("../services/notificationService");

const {
    REMINDER_INTERVAL_MINUTES,
    MISSED_ESCALATION_MINUTES,
    ETA_GRACE_MINUTES,
    MAX_REMINDERS_PER_JOURNEY,
    MAX_JOURNEY_AGE_HOURS
} = require("../constants/notification");

// Journeys the scheduler acts on. "Emergency" is deliberately excluded: an SOS
// is already live and its guardians are already alerted — asking "are you
// safe?" on a loop at that point is noise at the worst possible moment.
const REMINDER_STATUSES = ["Active"];

const MINUTE_MS = 60 * 1000;

const minutesSince = (date, now) =>
    date ? Math.floor((now - new Date(date).getTime()) / MINUTE_MS) : null;

// ==========================================
// 1. Safety check-in
// ==========================================
//
// Due when the traveller has neither confirmed nor been asked within the
// interval. Both timestamps are considered so an unanswered check does not
// re-fire every minute — the traveller is asked again one interval after the
// last ASK, and the escalation below is what handles continued silence.

const dueForSafetyCheck = (journey, now) => {

    if (journey.safetyCheckCount >= MAX_REMINDERS_PER_JOURNEY) return false;

    const lastContact = Math.max(
        journey.lastSafetyCheckAt ? new Date(journey.lastSafetyCheckAt).getTime() : 0,
        journey.lastSafeConfirmationAt ? new Date(journey.lastSafeConfirmationAt).getTime() : 0,
        journey.startedAt ? new Date(journey.startedAt).getTime() : 0
    );

    if (!lastContact) return false;

    return now - lastContact >= REMINDER_INTERVAL_MINUTES * MINUTE_MS;
};

const runSafetyCheck = async (journey, now) => {

    // Conditional claim. `lastSafetyCheckAt` must still be what this sweep read
    // for the update to apply, so a second worker looking at the same journey
    // updates nothing and sends nothing.
    const claimed = await Journey.updateOne(
        {
            _id: journey._id,
            status: { $in: REMINDER_STATUSES },
            lastSafetyCheckAt: journey.lastSafetyCheckAt ?? null
        },
        {
            $set: { lastSafetyCheckAt: new Date(now) },
            $inc: { safetyCheckCount: 1 }
        }
    );

    if (!claimed.modifiedCount) return false;

    await notificationService.notifySafetyCheck(journey.userId, journey);

    return true;
};

// ==========================================
// 2. Missed check-in escalation
// ==========================================
//
// Silence is measured from the last actual CONFIRMATION, not from the last
// question asked — ignoring three reminders in a row is exactly the state this
// is meant to catch.

const dueForEscalation = (journey, now) => {

    // Already escalated for this stretch of silence. Cleared when the traveller
    // next confirms, so a later silence escalates again.
    if (journey.missedCheckinNotifiedAt) return false;

    const since = journey.lastSafeConfirmationAt || journey.startedAt;

    if (!since) return false;

    return now - new Date(since).getTime() >= MISSED_ESCALATION_MINUTES * MINUTE_MS;
};

const runEscalation = async (journey, now) => {

    const claimed = await Journey.updateOne(
        {
            _id: journey._id,
            status: { $in: REMINDER_STATUSES },
            missedCheckinNotifiedAt: null
        },
        { $set: { missedCheckinNotifiedAt: new Date(now) } }
    );

    if (!claimed.modifiedCount) return false;

    await notificationService.notifyMissedCheckin(journey.userId, journey, {
        minutesSilent: minutesSince(
            journey.lastSafeConfirmationAt || journey.startedAt,
            now
        )
    });

    return true;
};

// ==========================================
// 3. Arrival reminder
// ==========================================
//
// Fires once, a short grace period after the estimated arrival time. Journeys
// with no ETA (Maps unavailable at start) are skipped rather than reminded at
// an invented time.

const dueForArrivalReminder = (journey, now) => {

    if (!journey.expectedArrivalAt) return false;

    if (journey.arrivalReminderSentAt) return false;

    const due = new Date(journey.expectedArrivalAt).getTime()
        + ETA_GRACE_MINUTES * MINUTE_MS;

    return now >= due;
};

const runArrivalReminder = async (journey, now) => {

    const claimed = await Journey.updateOne(
        {
            _id: journey._id,
            status: { $in: REMINDER_STATUSES },
            arrivalReminderSentAt: null
        },
        { $set: { arrivalReminderSentAt: new Date(now) } }
    );

    if (!claimed.modifiedCount) return false;

    await notificationService.notifyArrivalReminder(journey.userId, journey);

    return true;
};

// ==========================================
// Sweep
// ==========================================

const processJourney = async (journey, now, tally) => {

    // Escalation is evaluated before the routine check so that, on the tick
    // where both are due, the guardian circle is alerted rather than the
    // traveller merely being asked a fourth time.
    if (dueForEscalation(journey, now)) {
        if (await runEscalation(journey, now)) tally.escalations += 1;
    }

    if (dueForArrivalReminder(journey, now)) {
        if (await runArrivalReminder(journey, now)) tally.arrivalReminders += 1;
    }

    if (dueForSafetyCheck(journey, now)) {
        if (await runSafetyCheck(journey, now)) tally.safetyChecks += 1;
    }
};

/**
 * One pass over every active journey.
 *
 * Exported separately from the cron registration so it can be invoked directly
 * from a test or a script without waiting for a tick.
 *
 * Never throws. Returns a tally of what was sent.
 */
const sweepActiveJourneys = async () => {

    const now = Date.now();

    const tally = {
        scanned: 0,
        safetyChecks: 0,
        escalations: 0,
        arrivalReminders: 0,
        failed: 0
    };

    // Journeys started before this are abandoned, not live. Filtered in the
    // QUERY rather than per-journey so the sweep never even loads them.
    const oldestRelevant = new Date(now - MAX_JOURNEY_AGE_HOURS * 60 * MINUTE_MS);

    let journeys;

    try {

        // Projected deliberately: the sweep needs scheduling state and the
        // destination for the message, not the route geometry or the four
        // nearby-place arrays, which would dominate the payload.
        journeys = await Journey.find({
            status: { $in: REMINDER_STATUSES },
            startedAt: { $gte: oldestRelevant }
        })
            .select(
                "_id userId status startedAt destination currentLocation startLocation " +
                "expectedArrivalAt lastSafetyCheckAt lastSafeConfirmationAt " +
                "safetyCheckCount missedCheckinNotifiedAt arrivalReminderSentAt"
            )
            .lean();

    } catch (error) {

        console.error("⚠️  Reminder sweep could not load journeys:", error.message);

        return tally;
    }

    tally.scanned = journeys.length;

    for (const journey of journeys) {

        try {
            await processJourney(journey, now, tally);
        } catch (error) {
            tally.failed += 1;
            console.error(
                `⚠️  Reminder sweep failed for journey ${journey._id}:`,
                error.message
            );
        }
    }

    return tally;
};

module.exports = {
    sweepActiveJourneys,
    // Exposed for tests and diagnostics.
    dueForSafetyCheck,
    dueForEscalation,
    dueForArrivalReminder,
    REMINDER_STATUSES
};
