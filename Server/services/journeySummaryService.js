// Post-journey summary, statistics and recommendations.
//
// Feeds three surfaces from one computation: the Journey Summary screen, the
// AI Insights list and the exported PDF report. They must never disagree, so
// they share this service rather than each deriving their own numbers.
//
// THE RULE FOR THIS ENTIRE FILE: never invent unavailable data.
//
// Every number traces to a stored field, and every recommendation is gated on
// the data that justifies it actually existing. Where something was not
// recorded — no GPS track, no Maps estimate — the value is null and the client
// renders "Not recorded". A plausible-looking fabricated average speed is
// worse than an honest blank, because a safety product is believed.

const Incident = require("../models/Incident");
const Journey = require("../models/Journey");
const JourneyEvent = require("../models/JourneyEvent");
const User = require("../models/User");

const ApiError = require("../utils/ApiError");
const { haversineDistanceMeters } = require("../utils/geo");

const timelineService = require("./timelineService");

const {
    TIMELINE_EVENTS,
    AI_ALERT_EVENTS,
    GUARDIAN_ACTIVITY_EVENTS
} = require("../constants/timeline");

const { CATEGORY_META } = require("../constants/incident");

// ==========================================
// Track analysis
// ==========================================
//
// A "stop" is a run of consecutive fixes that stay inside STOP_RADIUS_METERS
// for at least STOP_MIN_SECONDS. Both thresholds matter: without the radius,
// GPS jitter while stationary reads as movement; without the duration, a
// traffic light reads as a stop.

const STOP_RADIUS_METERS = 40;
const STOP_MIN_SECONDS = 120;

// Fixes further apart than this are treated as a gap in recording (app
// backgrounded, signal lost) rather than as travel. Without this, a five-minute
// tunnel produces one enormous implied speed that becomes "maximum speed".
const MAX_SAMPLE_GAP_SECONDS = 300;

// Anything above this is a GPS artefact, not travel, for every travel mode
// this app supports.
const IMPLAUSIBLE_SPEED_KMH = 200;

const analyseTrack = (track = []) => {

    // Fewer than two fixes cannot describe movement at all.
    if (!Array.isArray(track) || track.length < 2) {
        return {
            recorded: false,
            samples: track?.length || 0,
            usableSegments: 0,
            discardedSegments: 0,
            maxSpeedKmh: null,
            averageSpeedKmh: null,
            movingSeconds: null,
            stops: null,
            trackedDistanceMeters: null
        };
    }

    const points = [...track]
        .filter((p) => Number.isFinite(p?.latitude) && Number.isFinite(p?.longitude) && p?.at)
        .sort((a, b) => new Date(a.at) - new Date(b.at));

    if (points.length < 2) {
        return {
            recorded: false,
            samples: points.length,
            usableSegments: 0,
            discardedSegments: 0,
            maxSpeedKmh: null,
            averageSpeedKmh: null,
            movingSeconds: null,
            stops: null,
            trackedDistanceMeters: null
        };
    }

    let maxSpeedKmh = 0;
    let movingSeconds = 0;
    let trackedDistanceMeters = 0;
    let stops = 0;

    // Segments rejected as GPS artefacts. Reported so a track that is mostly
    // noise can be treated as unusable rather than quietly averaged.
    let discardedSegments = 0;

    // Open stop candidate: where it began and when.
    let stopAnchor = null;
    let stopStartedAt = null;

    for (let i = 1; i < points.length; i += 1) {

        const previous = points[i - 1];
        const current = points[i];

        const seconds = (new Date(current.at) - new Date(previous.at)) / 1000;

        if (!(seconds > 0) || seconds > MAX_SAMPLE_GAP_SECONDS) {
            // Recording gap: it tells us nothing about speed, and the stop
            // candidate cannot be trusted across it either.
            stopAnchor = null;
            stopStartedAt = null;
            continue;
        }

        const meters = haversineDistanceMeters(previous, current);

        // Implied speed for this segment. A GPS jump — a coarse first fix, a
        // cached position, emerging from a tunnel — produces a segment that
        // says the user moved kilometres in seconds.
        const derivedKmh = (meters / seconds) * 3.6;

        // Such a segment is discarded ENTIRELY, from the distance and the time
        // as well as from the speed. Excluding it from the maximum but still
        // adding its phantom kilometres to the running totals is what produced
        // an average of 86,000 km/h in testing: a plausible-looking figure
        // derived from an impossible one, printed as fact in the summary and
        // the exported PDF. A discarded segment is a small gap in coverage; a
        // fabricated average is a lie.
        if (derivedKmh > IMPLAUSIBLE_SPEED_KMH) {
            discardedSegments += 1;
            stopAnchor = null;
            stopStartedAt = null;
            continue;
        }

        trackedDistanceMeters += meters;
        movingSeconds += seconds;

        // Prefer the device's own reading, which comes from the GPS chip and is
        // far more accurate than differencing two fixes.
        const reported = Number.isFinite(current.speedKmh) ? current.speedKmh : null;
        const speedKmh = reported != null ? reported : derivedKmh;

        if (speedKmh <= IMPLAUSIBLE_SPEED_KMH && speedKmh > maxSpeedKmh) {
            maxSpeedKmh = speedKmh;
        }

        // ---- stop detection ----
        if (!stopAnchor) {
            stopAnchor = previous;
            stopStartedAt = new Date(previous.at);
        }

        if (haversineDistanceMeters(stopAnchor, current) > STOP_RADIUS_METERS) {
            // Moved away. If the anchor was held long enough, that was a stop.
            const heldSeconds = (new Date(previous.at) - stopStartedAt) / 1000;
            if (heldSeconds >= STOP_MIN_SECONDS) stops += 1;

            stopAnchor = previous;
            stopStartedAt = new Date(previous.at);
        }
    }

    // A journey that ends while stationary ends inside a stop.
    if (stopAnchor && stopStartedAt) {
        const heldSeconds =
            (new Date(points[points.length - 1].at) - stopStartedAt) / 1000;
        if (heldSeconds >= STOP_MIN_SECONDS) stops += 1;
    }

    // A single usable segment is not a measurement of anything. Averaging one
    // pair of fixes and calling it the journey's average speed reads as a
    // finding when it is a coincidence, so the speed figures are withheld
    // below this floor and the UI shows "Not recorded" instead.
    const MIN_SEGMENTS_FOR_SPEED = 2;

    const usableSegments = points.length - 1 - discardedSegments;

    const averageSpeedKmh =
        movingSeconds > 0 && usableSegments >= MIN_SEGMENTS_FOR_SPEED
            ? Math.round((trackedDistanceMeters / movingSeconds) * 3.6 * 10) / 10
            : null;

    return {
        recorded: true,
        samples: points.length,
        usableSegments,
        discardedSegments,
        // Withheld alongside the average, for the same reason.
        maxSpeedKmh: usableSegments >= MIN_SEGMENTS_FOR_SPEED
            ? Math.round(maxSpeedKmh * 10) / 10
            : null,
        averageSpeedKmh,
        movingSeconds: Math.round(movingSeconds),
        stops,
        trackedDistanceMeters: Math.round(trackedDistanceMeters)
    };
};

// ==========================================
// Safety score
// ==========================================
//
// The journey's own score, distinct from the user's lifetime trust score.
// Starts from the route's infrastructure score (computed at journey start) and
// applies penalties for what actually happened on it.
//
// Weights are declared in one table so the number is explainable — the summary
// screen shows exactly which deductions applied.

const SCORE_PENALTIES = {
    sos: 30,
    unresolvedEmergency: 15,
    deviation: 5,
    aiAlert: 3,
    incident: 4,
    noSafeArrival: 10
};

const computeSafetyScore = (journey, counts, incidentCount) => {

    // The route score is 0 when Maps was unavailable at journey start. Scoring
    // from a 0 baseline would report every such journey as maximally unsafe,
    // which is a data gap being presented as a finding. 70 is the neutral
    // "no infrastructure data" starting point.
    const base = journey.safetyScore > 0 ? journey.safetyScore : 70;

    const deductions = [];

    const add = (label, amount) => {
        if (amount > 0) deductions.push({ label, points: amount });
    };

    const sosCount = counts[TIMELINE_EVENTS.SOS_TRIGGERED] || 0;
    const deviations = counts[TIMELINE_EVENTS.DEVIATION_DETECTED] || 0;
    const aiAlerts = AI_ALERT_EVENTS.reduce((sum, type) => sum + (counts[type] || 0), 0);

    add(`SOS triggered${sosCount > 1 ? ` ×${sosCount}` : ""}`, sosCount * SCORE_PENALTIES.sos);
    add(`Route deviation${deviations === 1 ? "" : "s"} ×${deviations}`, deviations * SCORE_PENALTIES.deviation);
    add(`AI safety alert${aiAlerts === 1 ? "" : "s"} ×${aiAlerts}`, aiAlerts * SCORE_PENALTIES.aiAlert);
    add(`Incident${incidentCount === 1 ? "" : "s"} reported ×${incidentCount}`, incidentCount * SCORE_PENALTIES.incident);

    if (journey.hadEmergency && !journey.emergencyResolvedAt) {
        add("Emergency never marked resolved", SCORE_PENALTIES.unresolvedEmergency);
    }

    if (journey.status === "Completed" && !journey.safeArrivalConfirmed) {
        add("Safe arrival not confirmed", SCORE_PENALTIES.noSafeArrival);
    }

    const total = deductions.reduce((sum, d) => sum + d.points, 0);

    return {
        score: Math.max(0, Math.min(100, Math.round(base - total))),
        base,
        // Stated explicitly when it is a stand-in, so the UI can say so.
        baseIsFallback: !(journey.safetyScore > 0),
        deductions
    };
};

// ==========================================
// Journey rating
// ==========================================

const RATINGS = [
    { min: 90, label: "Excellent", tone: "success" },
    { min: 75, label: "Good", tone: "success" },
    { min: 55, label: "Fair", tone: "warning" },
    { min: 35, label: "Poor", tone: "warning" },
    { min: 0, label: "Critical", tone: "danger" }
];

const rateJourney = (score) => RATINGS.find((r) => score >= r.min) || RATINGS[RATINGS.length - 1];

// ==========================================
// Guardian response timing
// ==========================================
//
// How long after the SOS the first guardian acknowledged. Null when there was
// no SOS, or when nobody acknowledged — the second case is itself a finding
// and is reported as such rather than as a zero.

const measureGuardianResponse = (events) => {

    const sos = events.find((e) => e.type === TIMELINE_EVENTS.SOS_TRIGGERED);

    if (!sos) return { applicable: false, seconds: null, acknowledged: false };

    const ack = events.find(
        (e) =>
            e.type === TIMELINE_EVENTS.GUARDIAN_ACKNOWLEDGED &&
            new Date(e.at) >= new Date(sos.at)
    );

    if (!ack) return { applicable: true, seconds: null, acknowledged: false };

    return {
        applicable: true,
        acknowledged: true,
        seconds: Math.max(0, Math.round((new Date(ack.at) - new Date(sos.at)) / 1000)),
        guardianName: ack.actorName || ""
    };
};

// ==========================================
// Recommendations (Module 3)
// ==========================================
//
// Every entry is gated on the fact that justifies it. Nothing is emitted from
// a null, and nothing is phrased more strongly than the data supports.

const RESPONSE_FAST_SECONDS = 120;
const RESPONSE_SLOW_SECONDS = 600;

const buildRecommendations = ({
    journey,
    counts,
    trackStats,
    incidents,
    guardianResponse,
    guardianCount,
    alternatives
}) => {

    const out = [];

    const push = (kind, tone, title, detail) =>
        out.push({ kind, tone, title, detail });

    // ---- Time of day ----
    const startedAt = new Date(journey.startedAt || journey.createdAt);
    const hour = startedAt.getHours();

    if (hour >= 22 || hour < 5) {
        push(
            "timing",
            "warning",
            "Travel earlier next time",
            `This journey started at ${startedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Late-night trips carry higher risk — an earlier departure is the single easiest improvement.`
        );
    } else {
        push(
            "timing",
            "success",
            "Departure time was sensible",
            `Starting at ${startedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} kept this journey in daylight hours.`
        );
    }

    // ---- Area risk ----
    if (journey.riskLevel === "High") {
        push(
            "area",
            "warning",
            "Avoid this area after dark",
            `The route scored ${journey.safetyScore}/100 for nearby safety infrastructure, which SHEild classes as high risk. Consider an alternative route or travelling with company.`
        );
    } else if (journey.riskLevel === "Low" && journey.safetyScore > 0) {
        push(
            "area",
            "success",
            "Well-covered route",
            `Good coverage of police, hospitals and transport nearby (${journey.safetyScore}/100).`
        );
    }

    // ---- Route choice ----
    // Only suggested when a genuinely safer alternative was actually offered.
    const chosenIndex = journey.recommendedRoute ?? 0;
    const chosen = alternatives.find((r) => r.routeIndex === chosenIndex) || alternatives[0];
    const safer = alternatives
        .filter((r) => (r.safetyScore || 0) > (chosen?.safetyScore || 0))
        .sort((a, b) => (b.safetyScore || 0) - (a.safetyScore || 0))[0];

    if (safer) {
        const label = safer.summary || `Route ${safer.routeIndex + 1}`;
        push(
            "route",
            "info",
            `Choose ${label} instead`,
            `${label} scored ${safer.safetyScore}/100 against the ${chosen?.safetyScore ?? 0}/100 of the route taken${safer.duration ? `, at ${safer.duration}` : ""}.`
        );
    }

    // ---- Guardian responsiveness ----
    if (guardianCount === 0) {
        push(
            "guardian",
            "warning",
            "No guardians in your circle",
            "Nobody was alerted during this journey. Adding one guardian is the highest-impact change you can make."
        );
    } else if (guardianResponse.applicable) {
        if (!guardianResponse.acknowledged) {
            push(
                "guardian",
                "danger",
                "Guardian response was delayed",
                "No guardian acknowledged the SOS during this journey. Check that your guardians have notifications enabled."
            );
        } else if (guardianResponse.seconds <= RESPONSE_FAST_SECONDS) {
            push(
                "guardian",
                "success",
                "Guardian responded quickly",
                `${guardianResponse.guardianName || "Your guardian"} acknowledged the alert in ${timelineService.formatSeconds(guardianResponse.seconds)}.`
            );
        } else if (guardianResponse.seconds >= RESPONSE_SLOW_SECONDS) {
            push(
                "guardian",
                "warning",
                "Guardian response was delayed",
                `The alert was acknowledged after ${timelineService.formatSeconds(guardianResponse.seconds)}. Consider adding a guardian who is usually reachable.`
            );
        }
    } else {
        const viewed = counts[TIMELINE_EVENTS.GUARDIAN_VIEWED] || 0;
        if (viewed > 0) {
            push(
                "guardian",
                "success",
                "Your circle was watching",
                `Guardians opened this journey ${viewed} time${viewed === 1 ? "" : "s"} while you travelled.`
            );
        }
    }

    // ---- Speed ----
    // Emitted ONLY when a track was actually recorded.
    if (trackStats.recorded && trackStats.maxSpeedKmh != null) {
        const mode = journey.travelMode || "";
        const limit = mode === "Walk" ? 12 : mode === "Bike" ? 45 : 90;

        if (trackStats.maxSpeedKmh <= limit) {
            push(
                "speed",
                "success",
                "Speed remained safe",
                `Peak speed was ${trackStats.maxSpeedKmh} km/h, within the expected range for ${mode || "this travel mode"}.`
            );
        } else {
            push(
                "speed",
                "warning",
                "Unusually high speed recorded",
                `Peak speed reached ${trackStats.maxSpeedKmh} km/h, above the expected range for ${mode || "this travel mode"}.`
            );
        }
    }

    // ---- Incidents crossed ----
    if (incidents.length > 0) {
        const categories = [...new Set(incidents.map((i) => CATEGORY_META[i.category]?.label || i.category))];
        push(
            "incidents",
            "warning",
            `${incidents.length} risky location${incidents.length === 1 ? "" : "s"} crossed`,
            `Community reports along this route: ${categories.join(", ")}.`
        );
    }

    // ---- Deviations ----
    const deviations = counts[TIMELINE_EVENTS.DEVIATION_DETECTED] || 0;
    if (deviations >= 3) {
        push(
            "route",
            "warning",
            "Route was left repeatedly",
            `${deviations} deviations were detected. If the planned route was impractical, choosing a different one next time will make tracking more accurate.`
        );
    }

    // ---- Outcome ----
    if (journey.safeArrivalConfirmed && !journey.hadEmergency) {
        push(
            "outcome",
            "success",
            "Journey completed safely",
            "Arrival confirmed with no emergencies raised."
        );
    } else if (journey.hadEmergency && journey.safeArrivalConfirmed) {
        push(
            "outcome",
            "success",
            "Emergency resolved safely",
            "An SOS was raised during this journey and you confirmed a safe arrival afterwards."
        );
    } else if (journey.status === "Completed" && !journey.safeArrivalConfirmed) {
        push(
            "outcome",
            "warning",
            "Arrival was never confirmed",
            "This journey ended without a safe-arrival confirmation, so it did not count towards your safety streak."
        );
    }

    return out;
};

// ==========================================
// Narrative
// ==========================================
//
// "What happened", stated from the record. Deliberately not sent to an LLM:
// this is a factual account of a safety incident, and a rephrasing layer that
// can drift is not worth the prose. The existing AI layer still supplies its
// own summary via /api/ai/journey/:id/summary, unchanged.

const buildNarrative = ({ journey, counts, trackStats, incidents, guardianResponse }) => {

    const parts = [];

    const from = journey.startLocation?.address || "the start point";
    const to = journey.destination?.address || "the destination";

    const startedAt = new Date(journey.startedAt || journey.createdAt);

    parts.push(
        `You travelled from ${from} to ${to}, setting off at ${startedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${journey.travelMode ? ` by ${journey.travelMode.toLowerCase()}` : ""}.`
    );

    if (journey.durationSeconds) {
        parts.push(
            `The trip took ${timelineService.formatSeconds(journey.durationSeconds)}${
                journey.distanceMeters ? ` over ${(journey.distanceMeters / 1000).toFixed(1)} km` : ""
            }.`
        );
    }

    if (trackStats.recorded && trackStats.stops > 0) {
        parts.push(
            `${trackStats.stops} stop${trackStats.stops === 1 ? "" : "s"} of two minutes or more ${trackStats.stops === 1 ? "was" : "were"} recorded along the way.`
        );
    }

    const deviations = counts[TIMELINE_EVENTS.DEVIATION_DETECTED] || 0;
    if (deviations > 0) {
        parts.push(`The planned route was left ${deviations} time${deviations === 1 ? "" : "s"}.`);
    }

    const aiAlerts = AI_ALERT_EVENTS.reduce((sum, type) => sum + (counts[type] || 0), 0);
    if (aiAlerts > 0) {
        parts.push(`SHEild raised ${aiAlerts} safety alert${aiAlerts === 1 ? "" : "s"} during the journey.`);
    }

    if (incidents.length > 0) {
        parts.push(`${incidents.length} incident report${incidents.length === 1 ? "" : "s"} ${incidents.length === 1 ? "was" : "were"} filed on this journey.`);
    }

    if (journey.hadEmergency) {
        const resolved = journey.emergencyResolvedAt
            ? ` It was resolved after ${timelineService.formatSeconds(
                Math.round((new Date(journey.emergencyResolvedAt) - new Date(journey.emergencyTime)) / 1000)
            )}.`
            : " It was never marked resolved.";

        const ack = guardianResponse.acknowledged
            ? ` ${guardianResponse.guardianName || "A guardian"} acknowledged it in ${timelineService.formatSeconds(guardianResponse.seconds)}.`
            : " No guardian acknowledged it.";

        parts.push(`An emergency SOS was raised.${ack}${resolved}`);
    }

    if (journey.safeArrivalConfirmed) {
        parts.push("You confirmed a safe arrival at the destination.");
    } else if (journey.status === "Completed") {
        parts.push("The journey was closed without a safe-arrival confirmation.");
    } else {
        parts.push(`The journey is currently ${journey.status.toLowerCase()}.`);
    }

    return parts.join(" ");
};

// ==========================================
// Public entry point
// ==========================================

/**
 * Full summary for one journey.
 *
 * Ownership is enforced by the caller passing the authenticated userId — the
 * lookup is scoped to it, so an unknown id and somebody else's journey are
 * indistinguishable from outside.
 */
const buildJourneySummary = async (journeyId, userId) => {

    const journey = await Journey.findOne({ _id: journeyId, userId }).lean();

    if (!journey) {
        throw ApiError.notFound("Journey not found");
    }

    const [events, counts, incidentDocs, user] = await Promise.all([
        JourneyEvent.find({ journeyId: journey._id }).sort({ at: 1 }).lean(),
        timelineService.countByType(journey._id),
        Incident.find({ journeyId: journey._id }).sort({ occurredAt: 1 }).lean(),
        User.findById(userId).select("fullName sheildId trustScore safetyLevel guardianIds").lean()
    ]);

    const timeline = events.map(JourneyEvent.toClient);
    const incidents = incidentDocs.map((i) => Incident.toClient(i, userId));

    const trackStats = analyseTrack(journey.track);
    const guardianResponse = measureGuardianResponse(timeline);
    const guardianCount = user?.guardianIds?.length || 0;

    const safety = computeSafetyScore(journey, counts, incidents.length);
    const rating = rateJourney(safety.score);

    const alternatives = (journey.alternativeRoutes || []).map((route, index) => ({
        routeIndex: route.routeIndex ?? index,
        summary: route.summary || "",
        distance: route.distance || "",
        duration: route.duration || "",
        safetyScore: route.safetyScore || 0,
        riskLevel: route.riskLevel || "",
        selected: (route.routeIndex ?? index) === (journey.recommendedRoute ?? 0)
    }));

    // Average speed prefers the recorded track. It falls back to
    // distance/duration, which is a coarser figure because it counts time spent
    // stopped as travel time — flagged via `derivedFrom` so the UI can say so.
    //
    // The fallback carries the SAME plausibility guard as the track analysis.
    // A journey whose duration is a few seconds (a test, a mis-clicked
    // start-then-finish, a clock skew) divides its full route distance by
    // almost nothing and yields tens of thousands of km/h. Withholding the
    // figure is correct; printing it is inventing a measurement.
    const fallbackSpeedKmh =
        journey.distanceMeters && journey.durationSeconds
            ? Math.round((journey.distanceMeters / journey.durationSeconds) * 3.6 * 10) / 10
            : null;

    const averageSpeedKmh =
        trackStats.averageSpeedKmh != null
            ? trackStats.averageSpeedKmh
            : fallbackSpeedKmh != null && fallbackSpeedKmh <= IMPLAUSIBLE_SPEED_KMH
                ? fallbackSpeedKmh
                : null;

    return {
        journey: {
            _id: String(journey._id),
            status: journey.status,
            travelMode: journey.travelMode || null,
            from: journey.startLocation?.address || "",
            to: journey.destination?.address || "",
            startedAt: journey.startedAt || journey.createdAt,
            endedAt: journey.endedAt || null,
            arrivalTime: journey.safeArrivalTime || journey.endedAt || null,
            expectedArrivalAt: journey.expectedArrivalAt || null,
            hadEmergency: !!journey.hadEmergency,
            safeArrivalConfirmed: !!journey.safeArrivalConfirmed,
            polyline: journey.polyline || "",
            startLocation: journey.startLocation || null,
            destination: journey.destination || null
        },

        // ---- Module 2 statistics ----
        stats: {
            distanceMeters: journey.distanceMeters || 0,
            durationSeconds: journey.durationSeconds || 0,
            // Planned vs actual: null when Maps gave no estimate.
            estimatedDurationSeconds: journey.trafficDurationSeconds || null,
            averageSpeedKmh,
            averageSpeedDerivedFrom: trackStats.averageSpeedKmh != null
                ? "track"
                : averageSpeedKmh != null ? "distance-over-duration" : null,
            // How much of the track survived plausibility filtering. Lets the
            // UI distinguish "no track" from "a track that was mostly noise".
            trackUsableSegments: trackStats.usableSegments,
            trackDiscardedSegments: trackStats.discardedSegments,
            maxSpeedKmh: trackStats.maxSpeedKmh,
            stops: trackStats.stops,
            trackRecorded: trackStats.recorded,
            trackSamples: trackStats.samples,
            deviations: counts[TIMELINE_EVENTS.DEVIATION_DETECTED] || 0,
            checkpoints: counts[TIMELINE_EVENTS.CHECKPOINT_REACHED] || 0,
            aiAlerts: AI_ALERT_EVENTS.reduce((sum, type) => sum + (counts[type] || 0), 0),
            guardianCheckIns: GUARDIAN_ACTIVITY_EVENTS.reduce(
                (sum, type) => sum + (counts[type] || 0),
                0
            ),
            sosCount: counts[TIMELINE_EVENTS.SOS_TRIGGERED] || 0,
            incidentCount: incidents.length,
            guardianCount
        },

        safety: {
            ...safety,
            rating: rating.label,
            ratingTone: rating.tone
        },

        guardianResponse,

        selectedRoute: alternatives.find((r) => r.selected) || null,
        alternatives,

        timeline,
        incidents,

        // ---- Module 3 ----
        narrative: buildNarrative({ journey, counts, trackStats, incidents, guardianResponse }),
        recommendations: buildRecommendations({
            journey,
            counts,
            trackStats,
            incidents,
            guardianResponse,
            guardianCount,
            alternatives
        }),

        user: user
            ? { fullName: user.fullName, sheildId: user.sheildId }
            : null
    };
};

module.exports = {
    buildJourneySummary,
    analyseTrack,
    computeSafetyScore,
    rateJourney
};
