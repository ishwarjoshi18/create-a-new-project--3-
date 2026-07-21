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

module.exports = mongoose.model("Journey", journeySchema);
