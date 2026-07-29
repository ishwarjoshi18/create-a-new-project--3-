const mongoose = require("mongoose");

const {
    TIMELINE_EVENT_VALUES,
    TIMELINE_SEVERITY,
    TIMELINE_SEVERITY_VALUES
} = require("../constants/timeline");

// ==========================================
// Journey Timeline Event
// ==========================================
//
// An append-only log of what happened during a journey. Its own collection
// rather than an array on Journey: a long journey can produce hundreds of
// events, and embedding them would grow the Journey document on every GPS tick
// and force every journey read (history lists, the guardian dashboard, the
// analytics aggregation) to carry the whole log it does not need.
//
// The timeline is also the SOURCE OF TRUTH for the journey summary's counts.
// "Route deviations: 2" means exactly the two deviation rows shown in the
// timeline — there is no separate counter that could disagree with it.
//
// Rows are never updated, only inserted, so a timeline can be trusted as a
// record of the journey rather than a mutable summary of it.

const eventLocationSchema = new mongoose.Schema(
    {
        latitude: Number,
        longitude: Number,
        address: String
    },
    { _id: false }
);

const journeyEventSchema = new mongoose.Schema(
    {
        journeyId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Journey",
            required: true,
            index: true
        },

        // Denormalized so the ownership check on a timeline read is a single
        // indexed query rather than a join through Journey.
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        type: {
            type: String,
            enum: TIMELINE_EVENT_VALUES,
            required: true,
            index: true
        },

        title: {
            type: String,
            required: true,
            trim: true
        },

        description: {
            type: String,
            default: "",
            trim: true
        },

        severity: {
            type: String,
            enum: TIMELINE_SEVERITY_VALUES,
            default: TIMELINE_SEVERITY.INFO
        },

        // A lucide-react icon name. Stored rather than derived so an exported
        // report carries its own presentation.
        icon: {
            type: String,
            default: "Circle"
        },

        // Optional: many events (route selected, guardian viewed) have no
        // meaningful place attached.
        location: {
            type: eventLocationSchema,
            default: null
        },

        // Which side produced the row. "system" is the scheduler and the
        // lifecycle hooks; "user"/"guardian" are actor-attributed.
        actor: {
            type: String,
            enum: ["system", "user", "guardian"],
            default: "system"
        },

        // Display name of the actor when there is one ("Priya · Sister"), so a
        // guardian event reads as a person rather than an id.
        actorName: {
            type: String,
            default: ""
        },

        // Free-form string map for anything type-specific: the route label, the
        // deviation distance, the risk score. String-only for the same reason
        // Notification.data is — it has to survive a JSON/FCM round-trip.
        meta: {
            type: Map,
            of: String,
            default: () => new Map()
        },

        // When the event HAPPENED, which is not always when it was written: a
        // client that was offline reports a deviation late, and the timeline
        // must order it by when it occurred.
        at: {
            type: Date,
            default: Date.now,
            index: true
        }
    },

    {
        timestamps: true
    }
);

// ==========================================
// Indexes
// ==========================================
//
// The only read pattern: one journey's events in chronological order.
journeyEventSchema.index({ journeyId: 1, at: 1 });

// Dedupe lookups and per-user analytics ("how many deviations this month").
journeyEventSchema.index({ userId: 1, type: 1, at: -1 });

// ==========================================
// Serializer
// ==========================================

journeyEventSchema.statics.toClient = (event) => {

    if (!event) return null;

    const raw = event.meta;

    const meta = raw instanceof Map
        ? Object.fromEntries(raw)
        : (raw && typeof raw === "object" ? { ...raw } : {});

    return {
        _id: String(event._id),
        journeyId: String(event.journeyId),
        type: event.type,
        title: event.title,
        description: event.description || "",
        severity: event.severity,
        icon: event.icon,
        location: event.location?.latitude != null
            ? {
                latitude: event.location.latitude,
                longitude: event.location.longitude,
                address: event.location.address || ""
            }
            : null,
        actor: event.actor,
        actorName: event.actorName || "",
        meta,
        at: event.at
    };
};

module.exports = mongoose.model("JourneyEvent", journeyEventSchema);
