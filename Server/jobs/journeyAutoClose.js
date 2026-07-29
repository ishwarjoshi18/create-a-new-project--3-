// Automatic journey closure (Module 5).
//
// Nothing currently ends a journey the user simply walked away from. The
// collection accumulates journeys left Active for days, which distorts every
// statistic that counts open journeys and leaves guardians believing somebody
// is still travelling.
//
// This closes a journey once it has gone silent for AUTO_CLOSE_HOURS, and is
// explicit that it is doing so: the journey is NOT marked as a safe arrival,
// because nobody confirmed one. It gets its own timeline event, its own
// notification wording, and `safeArrivalConfirmed` stays false so no safety
// streak or trust score is credited for a journey that was abandoned.
//
// The distinction matters. Silently closing these as "completed safely" would
// inflate exactly the metric the product is judged on.

const Journey = require("../models/Journey");
const User = require("../models/User");

const notificationService = require("../services/notificationService");
const timelineService = require("../services/timelineService");

const { emitToUser, SERVER_EVENTS } = require("../realtime");

const { TIMELINE_EVENTS, TIMELINE_SEVERITY } = require("../constants/timeline");
const { NOTIFICATION_TYPES } = require("../constants/notification");

// Silence after which a journey is considered abandoned. Twelve hours is well
// beyond any real journey this app supports, so a live traveller can never be
// closed out from under them.
const AUTO_CLOSE_HOURS = Number(process.env.AUTO_CLOSE_HOURS) || 12;

const HOUR_MS = 60 * 60 * 1000;

// Journeys eligible for auto-closure.
//
// "Emergency" is deliberately EXCLUDED. An SOS that nobody resolved is the
// single most important record in the system, and quietly closing it after
// twelve hours would erase an unresolved emergency from the open list — the
// one thing an operator most needs to see. Those stay open until a human acts.
const AUTO_CLOSE_STATUSES = ["Active"];

// ==========================================
// Silence measurement
// ==========================================
//
// The last sign of life from the USER — and only from the user.
//
// Every candidate here is something the traveller or their device did:
//
//   lastSafeConfirmationAt — they answered a check-in
//   track[last].at         — their device reported a position
//   startedAt / createdAt  — they began the journey
//
// `lastSafetyCheckAt` is deliberately EXCLUDED. It records when the SERVER
// asked "are you safe?", not when anyone answered. Including it meant the
// scheduler's own reminder writes counted as user activity, so a silent
// journey refreshed its own liveness every ten minutes and could never be
// closed — which is precisely the trap this comment originally warned about
// for updatedAt, and which testing caught: twelve genuinely abandoned
// journeys were scanned and none qualified.
//
// The rule: a timestamp only counts as activity if a human caused it.

const lastActivityAt = (journey) => {

    const candidates = [
        journey.lastSafeConfirmationAt,
        journey.startedAt,
        journey.createdAt
    ]
        .filter(Boolean)
        .map((value) => new Date(value).getTime());

    // The newest recorded track point is the strongest evidence of activity.
    const lastTrack = journey.track?.length
        ? new Date(journey.track[journey.track.length - 1].at).getTime()
        : null;

    if (lastTrack) candidates.push(lastTrack);

    return candidates.length ? Math.max(...candidates) : null;
};

// ==========================================
// Closure
// ==========================================

const closeJourney = async (journey, now) => {

    const silentMs = now - lastActivityAt(journey);
    const silentHours = Math.round(silentMs / HOUR_MS);

    // Conditional claim on status, exactly as the reminder sweep does: if the
    // user resumed between the query and this write, the update matches
    // nothing and no closure happens.
    const claimed = await Journey.updateOne(
        { _id: journey._id, status: { $in: AUTO_CLOSE_STATUSES } },
        {
            $set: {
                status: "Completed",
                endedAt: new Date(now),
                // Measured from the start to the last sign of life, not to
                // now — counting twelve hours of silence as travel time would
                // corrupt every duration statistic.
                durationSeconds: Math.max(
                    0,
                    Math.round((lastActivityAt(journey) - new Date(journey.startedAt).getTime()) / 1000),
                ),
                // NOT a safe arrival. Nobody confirmed anything.
                isSafe: false,
                safeArrivalConfirmed: false,
                autoClosed: true,
                autoClosedAt: new Date(now),
                autoClosedReason: `No activity for ${silentHours} hours`
            }
        },
    );

    if (!claimed.modifiedCount) return false;

    const user = await User.findById(journey.userId)
        .select("_id fullName sheildId")
        .lean();

    const sheildId = user?.sheildId || null;

    const closed = await Journey.findById(journey._id).lean();

    // ---- Timeline event ----
    await timelineService.record({
        journeyId: journey._id,
        userId: journey.userId,
        type: TIMELINE_EVENTS.JOURNEY_COMPLETED,
        title: "Journey closed automatically",
        description: `No location updates or check-ins were received for ${silentHours} hours, so SHEild closed this journey. It was not recorded as a safe arrival.`,
        severity: TIMELINE_SEVERITY.WARNING,
        icon: "AlertTriangle",
        location: closed?.currentLocation?.latitude != null
            ? {
                latitude: closed.currentLocation.latitude,
                longitude: closed.currentLocation.longitude,
                address: closed.currentLocation.address || ""
            }
            : null,
        actor: "system",
        meta: {
            autoClosed: "true",
            silentHours: String(silentHours),
            durationSeconds: String(closed?.durationSeconds || 0)
        },
        sheildId
    });

    // ---- Notifications ----
    //
    // Both sides are told. The traveller needs to know their journey is no
    // longer being tracked; the guardians need to know why the live view has
    // stopped, rather than being left to assume the worst.
    if (user) {

        await notificationService.notifyUser(
            user._id,
            {
                journeyId: journey._id,
                type: NOTIFICATION_TYPES.JOURNEY_ENDED,
                title: "Journey closed automatically",
                message: `Your journey to ${closed?.destination?.address || "your destination"} was closed after ${silentHours} hours without activity. It wasn't recorded as a safe arrival.`,
                severity: "warning",
                data: { journeyId: String(journey._id), autoClosed: "true" }
            },
            { sheildId },
        );

        await notificationService.notifyGuardians(
            user._id,
            {
                journeyId: journey._id,
                type: NOTIFICATION_TYPES.JOURNEY_ENDED,
                title: "Journey closed automatically",
                message: `${user.fullName}'s journey was closed after ${silentHours} hours without activity. No safe arrival was confirmed — you may want to check in with them.`,
                severity: "warning",
                data: {
                    journeyId: String(journey._id),
                    userName: user.fullName,
                    autoClosed: "true"
                }
            },
            { sheildId },
        );
    }

    // ---- Realtime ----
    if (sheildId) {
        emitToUser(sheildId, SERVER_EVENTS.JOURNEY_ENDED, {
            journeyId: String(journey._id),
            status: "Completed",
            autoClosed: true,
            reason: `No activity for ${silentHours} hours`
        });

        emitToUser(sheildId, SERVER_EVENTS.JOURNEY_STATUS, {
            journeyId: String(journey._id),
            status: "Completed"
        });
    }

    return true;
};

// ==========================================
// Sweep
// ==========================================

/**
 * One pass over stale journeys.
 *
 * Never throws. Returns a tally.
 */
const sweepStaleJourneys = async () => {

    const now = Date.now();

    const tally = { scanned: 0, closed: 0, failed: 0 };

    let journeys;

    try {

        // Only journeys old enough to possibly qualify are loaded; the precise
        // silence check happens per journey against its real activity.
        journeys = await Journey.find({
            status: { $in: AUTO_CLOSE_STATUSES },
            startedAt: { $lte: new Date(now - AUTO_CLOSE_HOURS * HOUR_MS) },
            autoClosed: { $ne: true }
        })
            // lastSafetyCheckAt is deliberately not selected — see
            // lastActivityAt above for why it must not influence this.
            .select(
                "_id userId status startedAt createdAt destination currentLocation " +
                "lastSafeConfirmationAt track",
            )
            .lean();

    } catch (error) {

        console.error("⚠️  Auto-close could not load journeys:", error.message);
        return tally;
    }

    tally.scanned = journeys.length;

    for (const journey of journeys) {

        try {

            const last = lastActivityAt(journey);

            if (!last) continue;

            if (now - last < AUTO_CLOSE_HOURS * HOUR_MS) continue;

            if (await closeJourney(journey, now)) tally.closed += 1;

        } catch (error) {

            tally.failed += 1;
            console.error(
                `⚠️  Auto-close failed for journey ${journey._id}:`,
                error.message,
            );
        }
    }

    return tally;
};

module.exports = {
    sweepStaleJourneys,
    lastActivityAt,
    AUTO_CLOSE_HOURS,
    AUTO_CLOSE_STATUSES
};
