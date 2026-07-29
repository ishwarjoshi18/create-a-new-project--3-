const mongoose = require("mongoose");

const { TRAVEL_MODES, DEFAULT_TRAVEL_MODE } = require("../constants/journey");

// ==========================================
// Reusable Sub-Schemas
// ==========================================
//
// Extracted because the same shape was repeated for the four "nearby place"
// arrays and the three location fields.

const locationSchema = {
    latitude: Number,
    longitude: Number,
    address: String
};

const nearbyPlaceSchema = new mongoose.Schema(
    {
        name: String,
        address: String,
        latitude: Number,
        longitude: Number
    },
    { _id: false }
);

// One signposted maneuver from the Directions API. Turn-by-turn previously had
// to infer turns from the overview polyline's geometry, which cannot tell a
// signposted junction from a bend in the road and never knows a street name.
const stepSchema = new mongoose.Schema(
    {
        instruction: String,
        // Google's own maneuver code: "turn-left", "roundabout-right",
        // "merge", "fork-left"... Empty on steps that are just "continue".
        maneuver: String,
        distanceMeters: Number,
        durationSeconds: Number,
        startLat: Number,
        startLng: Number,
        endLat: Number,
        endLng: Number,
        polyline: String
    },
    { _id: false }
);

const routeSchema = new mongoose.Schema(
    {
        routeIndex: Number,
        distance: String,
        duration: String,
        distanceValue: Number,
        durationValue: Number,
        polyline: String,
        // startAddress / endAddress are returned by mapServices and were
        // previously dropped because the schema did not declare them.
        startAddress: String,
        endAddress: String,
        riskLevel: String,
        safetyScore: Number,

        // ==========================
        // Live traffic
        // ==========================
        //
        // Populated only when Directions returns duration_in_traffic, which
        // needs departure_time and is driving-only. Zero means "not reported",
        // NOT "no delay" — consumers must fall back to durationValue.

        trafficDuration: String,
        trafficDurationValue: Number,
        trafficDelaySeconds: Number,

        // Google's own name for the route ("via NH 48"), used to label
        // alternatives the way a map app does.
        summary: String,

        steps: [stepSchema]
    },
    { _id: false }
);

// One recorded position along the journey.
//
// Needed because currentLocation is OVERWRITTEN on every update, so nothing
// survives from which average speed, maximum speed or stops could be derived.
// Kept deliberately small — four numbers per point — and capped on write (see
// TRACK_LIMIT in journeyController) so a long journey cannot grow the document
// without bound.
const trackPointSchema = new mongoose.Schema(
    {
        latitude: Number,
        longitude: Number,
        // Reported by the device where available (GPS gives it directly and
        // far more accurately than differencing two fixes). Null when the
        // browser does not supply it; the summary then derives speed from the
        // distance and time between consecutive points instead.
        speedKmh: Number,
        at: Date
    },
    { _id: false }
);

const journeySchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        guardianIds: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Guardian"
            }
        ],

        startLocation: locationSchema,

        destination: locationSchema,

        currentLocation: locationSchema,

        // How the user is travelling. Journeys created before this field
        // existed have no value, which analytics reports as "Unknown".
        travelMode: {
            type: String,
            enum: TRAVEL_MODES,
            default: DEFAULT_TRAVEL_MODE,
            index: true
        },

        // "Cancelled" is declared for cancellation reporting. No endpoint sets
        // it yet, so cancelledJourneys currently reports 0.
        status: {
            type: String,
            enum: ["Pending", "Active", "Completed", "Emergency", "Cancelled"],
            default: "Pending",
            index: true
        },

        startedAt: {
            type: Date,
            default: Date.now
        },

        endedAt: {
            type: Date
        },

        safeArrivalTime: {
            type: Date
        },

        isSafe: {
            type: Boolean,
            default: false
        },

        // Set ONLY by confirmSafeArrival. isSafe cannot be used to identify a
        // genuine safe arrival because endJourney also sets it to true, so
        // analytics would count merely-ended journeys as safe ones.
        safeArrivalConfirmed: {
            type: Boolean,
            default: false
        },

        isEmergency: {
            type: Boolean,
            default: false
        },

        emergencyTime: {
            type: Date
        },

        // Permanent record that an SOS occurred on this journey.
        //
        // isEmergency and emergencyTime are both RESET when a journey
        // completes, which erases the emergency from history and makes
        // retrospective analytics impossible. This flag is never reset.
        hadEmergency: {
            type: Boolean,
            default: false,
            index: true
        },

        emergencyResolvedAt: {
            type: Date
        },

        // ==========================
        // Measured Journey Metrics
        // ==========================
        //
        // distanceMeters comes from the Directions API when available, and
        // falls back to straight-line distance so stats still work while
        // Maps billing is disabled. durationSeconds is set on completion.

        distanceMeters: {
            type: Number,
            default: 0
        },

        durationSeconds: {
            type: Number,
            default: 0
        },

        // Traffic-aware estimate for the chosen route at the moment the
        // journey started. Kept separate from durationSeconds, which is the
        // MEASURED duration written on completion — conflating the two would
        // corrupt averageJourneyDuration statistics.
        trafficDurationSeconds: {
            type: Number,
            default: 0
        },

        trafficDelaySeconds: {
            type: Number,
            default: 0
        },

        // Recorded positions, oldest first. Capped on write. Empty on
        // journeys created before this field existed, which the summary
        // reports as "not recorded" rather than as zero.
        track: {
            type: [trackPointSchema],
            default: []
        },

        // ==========================
        // Safety Check-ins
        // ==========================
        //
        // State for the background reminder scheduler (jobs/journeyReminders).
        // Kept on the Journey rather than in the scheduler's memory so the
        // cycle survives a restart and so two instances cannot double-send:
        // every send is a conditional update on these timestamps.

        // When the traveller is expected to arrive. Computed at start from the
        // traffic-aware route estimate, so the ETA reminder fires against the
        // real prediction rather than a fixed timeout. Zero-duration estimates
        // (Maps disabled) leave this null and the ETA reminder is skipped.
        expectedArrivalAt: {
            type: Date,
            default: null,
            index: true
        },

        // Last time an "Are you safe?" check was raised.
        lastSafetyCheckAt: {
            type: Date,
            default: null
        },

        // Last time the traveller actually answered one. Seeded at journey
        // start: a journey that just began counts as freshly confirmed, so the
        // first check is due one full interval later, not immediately.
        lastSafeConfirmationAt: {
            type: Date,
            default: null
        },

        safetyCheckCount: {
            type: Number,
            default: 0
        },

        // Set once the guardian circle has been told the traveller went quiet,
        // so the escalation cannot repeat every minute.
        missedCheckinNotifiedAt: {
            type: Date,
            default: null
        },

        // Set once the "you haven't confirmed your arrival" nudge has fired.
        arrivalReminderSentAt: {
            type: Date,
            default: null
        },

        // ==========================
        // Automatic closure
        // ==========================
        //
        // Distinguishes a journey the user ended from one the scheduler closed
        // after prolonged silence. Kept as its own flag rather than inferred
        // from safeArrivalConfirmed, because "ended without confirming" and
        // "abandoned and auto-closed" are different facts and analytics should
        // not conflate them.

        autoClosed: {
            type: Boolean,
            default: false,
            index: true
        },

        autoClosedAt: {
            type: Date,
            default: null
        },

        autoClosedReason: {
            type: String,
            default: ""
        },

        // ==========================
        // Route Details
        // ==========================

        routeDistance: {
            type: String,
            default: ""
        },

        estimatedDuration: {
            type: String,
            default: ""
        },

        safetyScore: {
            type: Number,
            default: 0
        },

        recommendedRoute: {
            type: Number,
            default: 0
        },

        riskLevel: {
            type: String,
            enum: ["Low", "Medium", "High"],
            default: "Low"
        },

        startAddress: {
            type: String,
            default: ""
        },

        endAddress: {
            type: String,
            default: ""
        },

        polyline: {
            type: String,
            default: ""
        },

        alternativeRoutes: [routeSchema],

        // ==========================
        // Nearby Safety Points
        // ==========================

        nearbyPolice: [nearbyPlaceSchema],

        nearbyHospitals: [nearbyPlaceSchema],

        nearbyPetrolPumps: [nearbyPlaceSchema],

        nearbyMetroStations: [nearbyPlaceSchema]
    },

    {
        timestamps: true
    }
);

// ==========================================
// Indexes
// ==========================================
//
// The active-journey lookup { userId, status: { $in: [...] } } runs on almost
// every journey endpoint and on the guardian dashboard. Without this compound
// index it was a full collection scan on every request.

journeySchema.index({ userId: 1, status: 1 });

// Journey history: filter by user, sorted newest first.
journeySchema.index({ userId: 1, createdAt: -1 });

// The reminder scheduler sweeps every active journey once a minute. Without
// this it would scan the whole collection sixty times an hour, forever.
journeySchema.index({ status: 1, lastSafeConfirmationAt: 1 });

module.exports = mongoose.model("Journey", journeySchema);
