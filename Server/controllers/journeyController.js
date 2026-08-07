const Journey = require("../models/Journey");
const User = require("../models/User");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const { getRouteDetails, getSafetyContext } = require("../services/mapServices");

const {
    recordJourneyStart,
    recordEmergency,
    recordJourneyCompletion
} = require("../services/safetyIntelligenceService");

const { haversineDistanceMeters } = require("../utils/geo");

// Real-time fan-out. Every call is a no-op when the socket layer is not
// running, so responses are never affected by it.
const { emitToUser, SERVER_EVENTS } = require("../realtime");

// Durable notifications (MongoDB) plus FCM push to guardians.
const notificationService = require("../services/notificationService");

// Append-only journey timeline. Same fail-soft contract as notifications.
const timelineService = require("../services/timelineService");

const {
    validateStartJourney,
    validateUpdateLocation,
    validateJourneyId,
    validateSheildIdParam
} = require("../validators/journeyValidator");

const ACTIVE_JOURNEY_STATUSES = ["Active", "Emergency"];

// ==========================================
// Safety Score
// ==========================================
//
// Score is 0-100: how well the area around the route is covered by safety
// infrastructure. Weights now total exactly 100, so the thresholds in
// calculateRiskLevel are reachable.
//
// The previous weights totalled 58 while "Low" required >= 80, which made
// "Low" mathematically impossible — invisible while the Places API returned
// nothing, but wrong the moment real data arrived.
//
// `saturation` is how many places earn full marks for that category, so the
// score grades density instead of mere presence (one police station in 3 km
// is not the same as five).

const SAFETY_WEIGHTS = {
    policeStations: { weight: 35, saturation: 3 },
    hospitals: { weight: 25, saturation: 3 },
    metroStations: { weight: 15, saturation: 2 },
    busStops: { weight: 15, saturation: 3 },
    petrolPumps: { weight: 10, saturation: 2 }
};

const calculateSafetyScore = (context) =>
    Math.round(
        Object.entries(SAFETY_WEIGHTS).reduce((score, [key, { weight, saturation }]) => {

            const count = context[key]?.length || 0;

            return score + Math.min(count / saturation, 1) * weight;

        }, 0)
    );

const calculateRiskLevel = (score) => {

    if (score >= 80) return "Low";

    if (score >= 50) return "Medium";

    return "High";
};

// ==========================================
// Shared Journey Loader
// ==========================================
//
// The "find the journey, reject if it is already finished" preamble was
// repeated in updateLiveLocation, triggerSOS, confirmSafeArrival and
// endJourney.

const loadJourneyForUpdate = async (journeyId, userId) => {

    const journey = await Journey.findById(journeyId);

    if (!journey) {
        throw ApiError.notFound("Journey not found");
    }

    // Ownership: a valid token for one account must never be able to update,
    // end, or raise an SOS on somebody else's journey.
    if (String(journey.userId) !== String(userId)) {
        throw ApiError.forbidden("This journey doesn't belong to you");
    }

    if (journey.status === "Completed") {
        throw ApiError.badRequest("Journey already completed");
    }

    return journey;
};

// ==========================================
// SHEild ID Ownership
// ==========================================
//
// Journey routes address the user by sheildId in the body or URL. That value
// is caller-supplied, so it must be checked against the token rather than
// trusted.

const assertOwnsSheildId = (req, sheildId) => {

    if (req.user?.sheildId !== sheildId) {
        throw ApiError.forbidden("You can only access your own journeys");
    }
};

// Compact safety summary attached to completion responses, so a client can
// show a level-up or newly unlocked badge without a second request.
// Purely additive: existing response fields are untouched.
const summarizeSafety = (safety) => {

    if (!safety) return null;

    return {
        safetyLevel: safety.safetyLevel,
        safetyBadge: safety.safetyBadge,
        unlockedBadges: safety.badges.filter((badge) =>
            safety.unlockedNow.includes(badge.code)
        )
    };
};

// ==========================================
// Notification Dispatch
// ==========================================
//
// Notifications are reported on, not depended on. An SOS must be recorded and
// answered whether or not MongoDB accepted the notification row or FCM was
// reachable, so every dispatch is awaited for ordering but can only ever log.

const notifySafely = async (label, work) => {

    try {
        return await work;
    } catch (error) {
        console.error(`⚠️  Notification (${label}) failed:`, error.message);
        return null;
    }
};

// ==========================================
// Location Track
// ==========================================
//
// Newest points win once the cap is reached. 1000 fixes at the client's ~10s
// cadence is roughly three hours of continuous tracking, which covers any
// realistic journey; beyond that the oldest are dropped rather than the write
// failing or the document growing unbounded.
const TRACK_LIMIT = 1000;

const appendTrackPoint = async (journeyId, point, reportedSpeedKmh) => {

    try {

        const speedKmh = Number(reportedSpeedKmh);

        await Journey.updateOne(
            { _id: journeyId },
            {
                $push: {
                    track: {
                        $each: [{
                            latitude: point.latitude,
                            longitude: point.longitude,
                            // Stored only when the device actually reported it.
                            // A fabricated 0 would be indistinguishable from
                            // "stationary" and would corrupt the speed stats.
                            speedKmh: Number.isFinite(speedKmh) && speedKmh >= 0
                                ? speedKmh
                                : undefined,
                            at: new Date()
                        }],
                        $slice: -TRACK_LIMIT
                    }
                }
            }
        );

    } catch (error) {

        // Losing one sample degrades the summary's speed stats slightly; it
        // must never fail the location update the guardians depend on.
        console.error("⚠️  Track point append failed:", error.message);
    }
};

const findUserBySheildId = async (sheildId, projection = "_id") => {

    const user = await User.findOne({ sheildId }).select(projection).lean();

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    return user;
};

// ==========================================
// Start Journey
// ==========================================

const startJourney = asyncHandler(async (req, res) => {

    const { sheildId, startLocation, destination, travelMode } =
        validateStartJourney(req.body);

    assertOwnsSheildId(req, sheildId);

    // fullName is now selected too: the guardian notification names the person
    // who started the journey.
    const user = await User.findOne({ sheildId })
        .select("_id fullName sheildId guardianIds")
        .lean();

    if (!user) {
        throw ApiError.notFound("User not found");
    }

    // Reject before doing any (billable) Maps work.
    const existingJourney = await Journey.exists({
        userId: user._id,
        status: { $in: ACTIVE_JOURNEY_STATUSES }
    });

    if (existingJourney) {
        throw ApiError.badRequest("User already has an active journey");
    }

    // Both calls are key-guarded and fail soft to empty results, so a Maps
    // outage or a missing GOOGLE_MAPS_API_KEY degrades the journey's route
    // data instead of blocking the journey from starting.
    const [routes, safetyContext] = await Promise.all([
        getRouteDetails(startLocation, destination),
        getSafetyContext(startLocation)
    ]);

    const safetyScore = calculateSafetyScore(safetyContext);

    const bestRoute = routes[0] || null;

    // Prefer the real road distance from Directions. Fall back to
    // straight-line distance so distance statistics still work while Maps
    // billing is disabled.
    const distanceMeters = bestRoute?.distanceValue
        || haversineDistanceMeters(startLocation, destination);

    // Estimated arrival, used by the scheduler to raise the "you haven't
    // confirmed your arrival" reminder. Prefers the traffic-aware figure.
    // Null when Maps returned no estimate at all, in which case that reminder
    // simply never fires rather than firing at an invented time.
    const etaSeconds =
        bestRoute?.trafficDurationValue || bestRoute?.durationValue || 0;

    const startedAt = new Date();

    const journey = await Journey.create({
        userId: user._id,
        guardianIds: user.guardianIds,
        startLocation,
        destination,
        currentLocation: startLocation,
        travelMode,
        status: "Active",

        startedAt,

        // A journey that has just begun counts as freshly confirmed, so the
        // first "Are you safe?" is due one full interval from now instead of
        // on the scheduler's very next tick.
        lastSafeConfirmationAt: startedAt,
        expectedArrivalAt: etaSeconds > 0
            ? new Date(startedAt.getTime() + etaSeconds * 1000)
            : null,

        routeDistance: bestRoute?.distance || "",
        estimatedDuration: bestRoute?.duration || "",
        recommendedRoute: bestRoute?.routeIndex || 0,
        startAddress: bestRoute?.startAddress || "",
        endAddress: bestRoute?.endAddress || "",
        polyline: bestRoute?.polyline || "",
        alternativeRoutes: routes,

        // Traffic-aware duration for the chosen route. Falls back to the
        // free-flow estimate when Directions returns no traffic model.
        trafficDurationSeconds:
            bestRoute?.trafficDurationValue || bestRoute?.durationValue || 0,
        trafficDelaySeconds: bestRoute?.trafficDelaySeconds || 0,

        safetyScore,
        riskLevel: calculateRiskLevel(safetyScore),
        distanceMeters,

        nearbyPolice: safetyContext.policeStations,
        nearbyHospitals: safetyContext.hospitals,
        nearbyPetrolPumps: safetyContext.petrolPumps,
        nearbyMetroStations: safetyContext.metroStations
    });

    // Counts the journey and flags night travel. Never blocks the response.
    await recordJourneyStart(user._id, journey);

    // Guardians previously waited up to a full poll interval to learn a
    // journey had begun.
    emitToUser(sheildId, SERVER_EVENTS.JOURNEY_STARTED, { journey });

    // Durable copy + push, so a guardian whose app is closed still learns the
    // journey started.
    await notifySafely(
        "journey-started",
        notificationService.notifyJourneyStarted(user, journey)
    );

    // Opening entries on the journey's timeline. Recorded in the order they
    // happened so the timeline reads correctly: planned, then route chosen,
    // then tracking began.
    await notifySafely("timeline-created", timelineService.recordJourneyCreated(journey, { sheildId }));

    if (bestRoute) {
        await notifySafely(
            "timeline-route",
            timelineService.recordRouteSelected(journey, {
                sheildId,
                routeLabel: bestRoute.summary || "",
                routeIndex: bestRoute.routeIndex ?? 0
            })
        );
    }

    await notifySafely("timeline-started", timelineService.recordJourneyStarted(journey, { sheildId }));

    return sendSuccess(res, {
        status: 201,
        message: "Journey Started Successfully",
        data: {
            journey,
            routes,
            nearbyPolice: safetyContext.policeStations,
            nearbyHospitals: safetyContext.hospitals,
            nearbyPetrolPumps: safetyContext.petrolPumps,
            nearbyMetroStations: safetyContext.metroStations
        }
    });
});

// ==========================================
// Get Current Journey
// ==========================================

const getCurrentJourney = asyncHandler(async (req, res) => {

    const { sheildId } = validateSheildIdParam(req.params);

    assertOwnsSheildId(req, sheildId);

    const user = await findUserBySheildId(sheildId);

    const journey = await Journey.findOne({
        userId: user._id,
        status: { $in: ACTIVE_JOURNEY_STATUSES }
    }).lean();

    if (!journey) {
        throw ApiError.notFound("No Active Journey Found");
    }

    return sendSuccess(res, {
        data: { journey }
    });
});

// ==========================================
// Update Live Location
// ==========================================

const updateLiveLocation = asyncHandler(async (req, res) => {

    const { journeyId, currentLocation } = validateUpdateLocation(req.body);

    const journey = await loadJourneyForUpdate(journeyId, req.user.id);

    journey.currentLocation = currentLocation;

    await journey.save();

    // Append to the recorded track, which is what makes average speed, maximum
    // speed and stop detection possible at all — currentLocation above is
    // overwritten every tick and leaves nothing behind.
    //
    // Done as a separate $push rather than through the document so the array
    // can be capped atomically: $slice keeps only the newest TRACK_LIMIT
    // points, so a long journey (or a chatty client) can never grow the
    // document without bound.
    await appendTrackPoint(journey._id, currentLocation, req.body?.speedKmh);

    // Sockets carry the position the instant it moves; this emit is the
    // durable one, so a guardian who joined late still sees the saved fix.
    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_LOCATION, {
        journeyId: String(journey._id),
        currentLocation: journey.currentLocation,
        persisted: true
    });

    return sendSuccess(res, {
        message: "Location Updated Successfully",
        data: {
            currentLocation: journey.currentLocation,
            updatedAt: journey.updatedAt
        }
    });
});

// ==========================================
// Trigger SOS
// ==========================================

const triggerSOS = asyncHandler(async (req, res) => {

    const { journeyId } = validateJourneyId(req.body);

    const journey = await loadJourneyForUpdate(journeyId, req.user.id);

    if (journey.status === "Emergency") {
        throw ApiError.badRequest("SOS already triggered");
    }

    journey.status = "Emergency";
    journey.isEmergency = true;
    journey.emergencyTime = new Date();

    // Permanent flag: isEmergency and emergencyTime are cleared on completion,
    // so analytics would otherwise lose all record of this SOS.
    journey.hadEmergency = true;

    await journey.save();

    // Trust score penalty, streak resets and emergency counters. A missing
    // user is a no-op inside the service, so an orphaned journey can never
    // fail the SOS after it has already been recorded.
    await recordEmergency(journey.userId);

    // The one event that must not wait for a poll.
    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_SOS, {
        journeyId: String(journey._id),
        status: journey.status,
        currentLocation: journey.currentLocation,
        destination: journey.destination,
        emergencyTime: journey.emergencyTime,
        nearestPolice: journey.nearbyPolice?.[0] || null,
        nearestHospital: journey.nearbyHospitals?.[0] || null
    });

    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_STATUS, {
        journeyId: String(journey._id),
        status: journey.status
    });

    // Guardian alert notifications: one durable row per guardian plus a
    // high-priority FCM push, so the circle is reached even with every app
    // closed. Awaited so the response can report how many were alerted.
    //
    // req.user.demo is only ever true for a token issued by POST
    // /api/auth/demo (see utils/token.js). A demo emergency still runs every
    // other step here for real — the journey really flips to Emergency, the
    // timeline really records it, the traveller's own device really sees the
    // full SOS pipeline — it just never pages an outside guardian's device.
    const alerted = await notifySafely(
        "sos-alert",
        notificationService.notifySosAlert(journey.userId, journey, {
            notifyGuardians: !req.user?.demo
        })
    );

    await notifySafely(
        "timeline-sos",
        timelineService.recordSosTriggered(journey, { sheildId: req.user.sheildId })
    );

    return sendSuccess(res, {
        message: "SOS Triggered Successfully",
        data: {
            emergency: {
                journeyId: journey._id,
                guardianIds: journey.guardianIds,
                currentLocation: journey.currentLocation,
                destination: journey.destination,
                emergencyTime: journey.emergencyTime,
                status: journey.status,
                // How many guardians actually received a notification row.
                // Purely additive; existing fields are untouched.
                guardiansNotified: alerted?.guardians?.length || 0
            }
        }
    });
});

// ==========================================
// Journey Completion
// ==========================================
//
// endJourney and confirmSafeArrival previously duplicated this block almost
// line for line. The only difference is that confirming a safe arrival also
// credits the user's safety stats, which endJourney did not do. That
// distinction is preserved.

const completeJourney = async (journey, { confirmed = false } = {}) => {

    const now = new Date();

    // Measured duration, used for averageJourneyDuration statistics.
    journey.durationSeconds = Math.max(
        0,
        Math.round((now - new Date(journey.startedAt || now)) / 1000)
    );

    if (journey.hadEmergency) {
        journey.emergencyResolvedAt = now;
    }

    journey.status = "Completed";
    journey.isSafe = true;
    journey.safeArrivalConfirmed = confirmed;
    journey.isEmergency = false;
    journey.emergencyTime = null;
    journey.safeArrivalTime = now;
    journey.endedAt = now;

    await journey.save();

    return journey;
};

// ==========================================
// Confirm Safe Arrival
// ==========================================

const confirmSafeArrival = asyncHandler(async (req, res) => {

    const { journeyId } = validateJourneyId(req.body);

    const journey = await loadJourneyForUpdate(journeyId, req.user.id);

    await completeJourney(journey, { confirmed: true });

    // credited: awards trust score, streaks and badges. A journey that went
    // through SOS and still ended safely earns the higher "emergency resolved"
    // bonus instead of the routine safe-journey award.
    const safety = await recordJourneyCompletion(journey.userId, journey, {
        credited: true
    });

    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_SAFE_ARRIVAL, {
        journeyId: String(journey._id),
        destination: journey.destination,
        safeArrivalTime: journey.safeArrivalTime,
        durationSeconds: journey.durationSeconds,
        distanceMeters: journey.distanceMeters
    });

    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_STATUS, {
        journeyId: String(journey._id),
        status: journey.status
    });

    // hadEmergency is never reset on completion, so it still reads true here
    // for a journey that went through an SOS. Those guardians were told help
    // was needed and must be told it no longer is.
    await notifySafely(
        "safe-arrival",
        journey.hadEmergency
            ? notificationService.notifySosResolved(journey.userId, journey, {
                notifyGuardians: !req.user?.demo
            })
            : notificationService.notifySafeArrival(journey.userId, journey)
    );

    // A journey that went through an SOS gets both rows: the emergency closing
    // and the safe arrival are two distinct facts, and a post-incident review
    // needs to see them separately.
    if (journey.hadEmergency) {
        await notifySafely(
            "timeline-emergency-resolved",
            timelineService.recordEmergencyResolved(journey, { sheildId: req.user.sheildId })
        );
    }

    await notifySafely(
        "timeline-safe-arrival",
        timelineService.recordSafeArrival(journey, { sheildId: req.user.sheildId })
    );

    await notifySafely(
        "timeline-completed",
        timelineService.recordJourneyCompleted(journey, { sheildId: req.user.sheildId })
    );

    return sendSuccess(res, {
        message: "Safe Arrival Confirmed",
        data: {
            journey,
            safety: summarizeSafety(safety)
        }
    });
});

// ==========================================
// Confirm Safety Check-in
// ==========================================
//
// The "Yes, I'm Safe" answer to a scheduled "Are you safe?" reminder. It is
// deliberately NOT the same as confirming arrival: the journey stays active and
// tracking continues — the traveller has only said they are okay right now.
//
// Recording the answer is what stops the escalation: the scheduler measures
// silence from lastSafeConfirmationAt, so this both resets the missed-check-in
// clock and clears any escalation already sent.

const confirmSafetyCheck = asyncHandler(async (req, res) => {

    const { journeyId } = validateJourneyId(req.body);

    const journey = await loadJourneyForUpdate(journeyId, req.user.id);

    const now = new Date();

    journey.lastSafeConfirmationAt = now;

    // Cleared so a later silence escalates again rather than being suppressed
    // by the earlier notification.
    journey.missedCheckinNotifiedAt = null;

    await journey.save();

    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_STATUS, {
        journeyId: String(journey._id),
        status: journey.status,
        lastSafeConfirmationAt: now
    });

    return sendSuccess(res, {
        message: "Safety Check-in Confirmed",
        data: {
            journeyId: String(journey._id),
            lastSafeConfirmationAt: now,
            status: journey.status
        }
    });
});

// ==========================================
// End Journey
// ==========================================

const endJourney = asyncHandler(async (req, res) => {

    const { journeyId } = validateJourneyId(req.body);

    const journey = await loadJourneyForUpdate(journeyId, req.user.id);

    await completeJourney(journey);

    // credited: false — ending a journey records journey statistics but does
    // NOT award trust score or streaks. This preserves the existing behaviour
    // where only a confirmed safe arrival credits safety stats.
    await recordJourneyCompletion(journey.userId, journey, { credited: false });

    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_ENDED, {
        journeyId: String(journey._id),
        status: journey.status,
        endedAt: journey.endedAt,
        durationSeconds: journey.durationSeconds
    });

    emitToUser(req.user.sheildId, SERVER_EVENTS.JOURNEY_STATUS, {
        journeyId: String(journey._id),
        status: journey.status
    });

    // Closed without a safe-arrival confirmation, so only the completion row —
    // recording a safe arrival here would overstate what actually happened.
    await notifySafely(
        "timeline-completed",
        timelineService.recordJourneyCompleted(journey, { sheildId: req.user.sheildId })
    );

    return sendSuccess(res, {
        message: "Journey Completed Successfully",
        data: { journey }
    });
});

// ==========================================
// Journey History
// ==========================================

const getJourneyHistory = asyncHandler(async (req, res) => {

    const { sheildId } = validateSheildIdParam(req.params);

    assertOwnsSheildId(req, sheildId);

    const user = await findUserBySheildId(sheildId);

    // Served by the { userId, createdAt } index. .lean() avoids hydrating a
    // full Mongoose document per journey for a read-only response.
    const journeys = await Journey.find({ userId: user._id })
        .sort({ createdAt: -1 })
        .select("-__v")
        .lean();

    return sendSuccess(res, {
        data: {
            totalJourneys: journeys.length,
            journeys
        }
    });
});

module.exports = {
    startJourney,
    getCurrentJourney,
    updateLiveLocation,
    endJourney,
    triggerSOS,
    confirmSafeArrival,
    confirmSafetyCheck,
    getJourneyHistory
};
