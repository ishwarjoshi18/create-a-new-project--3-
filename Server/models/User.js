const mongoose = require("mongoose");

const {
    SAFETY_LEVELS,
    SAFETY_LEVEL_VALUES,
    BADGE_CODES
} = require("../constants/safety");

// ==========================================
// Achievement Badge (embedded)
// ==========================================
//
// Badges are append-only. unlockedAt records when the user earned it.

const badgeSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: true,
            enum: BADGE_CODES
        },
        name: {
            type: String,
            required: true
        },
        unlockedAt: {
            type: Date,
            default: Date.now
        }
    },
    { _id: false }
);

// ==========================================
// Journey Statistics (embedded)
// ==========================================
//
// Denormalized counters maintained on write, so the profile and analytics
// endpoints never have to aggregate the full Journey collection just to show
// a total. Time-windowed analytics still aggregate Journey directly.

const journeyStatsSchema = new mongoose.Schema(
    {
        totalJourneys: { type: Number, default: 0 },
        completedJourneys: { type: Number, default: 0 },
        emergencyJourneys: { type: Number, default: 0 },
        cancelledJourneys: { type: Number, default: 0 },
        nightJourneys: { type: Number, default: 0 },

        totalDistanceMeters: { type: Number, default: 0 },
        totalDurationSeconds: { type: Number, default: 0 },
        averageJourneyDurationSeconds: { type: Number, default: 0 }
    },
    { _id: false }
);

const userSchema = new mongoose.Schema(
    {
        sheildId: {
            type: String,
            unique: true,
            required: true,
            immutable: true,
            index: true
        },

        fullName: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            unique: true,
            required: true,
            lowercase: true,
            trim: true
        },

        phone: {
            type: String,
            required: true,
            unique: true,
            match: /^[0-9]{10}$/
        },

        // select:false keeps the hash out of every query result by default.
        // Login is the only place that needs it and asks for it explicitly
        // via .select("+password").
        password: {
            type: String,
            required: true,
            select: false
        },

        guardianIds: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Guardian"
            }
        ],

        // ==========================
        // Safety Stats
        // ==========================

        // Consecutive safe journeys (existing semantics, unchanged).
        safetyStreak: {
            type: Number,
            default: 0
        },

        longestSafetyStreak: {
            type: Number,
            default: 0
        },

        // Consecutive CALENDAR DAYS with at least one safe journey. Tracked
        // separately from safetyStreak because the "7/30 Day Streak" badges
        // measure days, not journey count.
        currentDayStreak: {
            type: Number,
            default: 0
        },

        longestDayStreak: {
            type: Number,
            default: 0
        },

        totalSafeJourneys: {
            type: Number,
            default: 0
        },

        trustScore: {
            type: Number,
            default: 100,
            min: 0,
            max: 100
        },

        lastSafeJourney: {
            type: Date
        },

        emergencyCount: {
            type: Number,
            default: 0
        },

        // Legacy tier (Bronze -> Diamond). Retained so existing consumers of
        // user.safetyBadge keep working; safetyLevel is the new system.
        safetyBadge: {
            type: String,
            enum: ["Bronze", "Silver", "Gold", "Diamond"],
            default: "Bronze"
        },

        safetyLevel: {
            type: String,
            enum: SAFETY_LEVEL_VALUES,
            default: SAFETY_LEVELS.BEGINNER
        },

        badges: {
            type: [badgeSchema],
            default: []
        },

        stats: {
            type: journeyStatsSchema,
            default: () => ({})
        },

        isVerified: {
            type: Boolean,
            default: false
        },

        // ==========================
        // Demo Mode
        // ==========================
        //
        // Set only by POST /api/auth/demo, never by signup. Marks an account
        // that exists purely so a visitor can use the real app without
        // registering — same schema, same journeys, same everything else.
        // The one place this is read is the SOS controller, to keep a demo
        // emergency from paging a real guardian's device.
        isDemo: {
            type: Boolean,
            default: false
        },

        // ==========================
        // Moderation privilege
        // ==========================
        //
        // Additive, and deliberately NOT part of the JWT.
        //
        // Putting it in the token would mean changing how tokens are signed —
        // touching authentication, which this work must not do — and would let
        // a privilege stay live in an already-issued token for its full 7-day
        // expiry after being revoked. Reading it from the database on each
        // admin request costs one indexed lookup and makes revocation
        // immediate.
        //
        // There is no endpoint that grants this. It is set out-of-band (a
        // direct database update, or scripts/grantAdmin.js), because an API
        // that can promote an account is an API that can be abused to promote
        // one.
        isAdmin: {
            type: Boolean,
            default: false,
            index: true
        }
    },

    {
        timestamps: true
    }
);

module.exports = mongoose.model("User", userSchema);
