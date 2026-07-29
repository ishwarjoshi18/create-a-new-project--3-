require("dotenv").config();

const mongoose = require("mongoose");

const connectDB = require("../config/db");
const User = require("../models/User");
const Journey = require("../models/Journey");

const { haversineDistanceMeters, daysBetween } = require("../utils/geo");
const { syncDerivedState } = require("../services/safetyIntelligenceService");
const { isNightTime } = require("../constants/safety");

// ==========================================
// Safety Intelligence Backfill
// ==========================================
//
//   node scripts/backfillSafetyIntelligence.js            (dry run)
//   node scripts/backfillSafetyIntelligence.js --apply    (writes)
//
// Rebuilds journey statistics, streaks, safety levels and achievement badges
// for records created before the Safety Intelligence System existed.
//
// LIMITS OF RECONSTRUCTION
//
//   hadEmergency          Legacy journeys cleared isEmergency/emergencyTime on
//                         completion, so a past SOS is unrecoverable per
//                         journey. Only journeys still in Emergency state can
//                         be flagged. User.emergencyCount is preserved as the
//                         authoritative lifetime total.
//
//   safeArrivalConfirmed  Legacy endJourney and confirmSafeArrival wrote
//                         identical fields, so the two are indistinguishable
//                         in history. Completed + isSafe is used as the
//                         proxy, which may over-count safe arrivals.
//
// The script is idempotent: running it twice produces the same result.

const APPLY = process.argv.includes("--apply");

const log = (...args) => console.log(...args);

// ==========================================
// Phase 1: Journey Fields
// ==========================================

const backfillJourneys = async () => {

    const journeys = await Journey.find({
        $or: [
            { distanceMeters: { $in: [null, 0] } },
            { durationSeconds: { $in: [null, 0] } },
            { safeArrivalConfirmed: { $exists: false } },
            { hadEmergency: { $exists: false } }
        ]
    }).select(
        "startLocation destination startedAt endedAt status isSafe isEmergency " +
        "distanceMeters durationSeconds alternativeRoutes"
    );

    let updated = 0;

    for (const journey of journeys) {

        const patch = {};

        // Prefer real road distance, else straight-line fallback.
        if (!journey.distanceMeters) {
            patch.distanceMeters =
                journey.alternativeRoutes?.[0]?.distanceValue ||
                haversineDistanceMeters(journey.startLocation, journey.destination);
        }

        if (!journey.durationSeconds && journey.endedAt && journey.startedAt) {
            patch.durationSeconds = Math.max(
                0,
                Math.round((new Date(journey.endedAt) - new Date(journey.startedAt)) / 1000)
            );
        }

        // Proxy: see LIMITS note above.
        if (journey.safeArrivalConfirmed === undefined) {
            patch.safeArrivalConfirmed =
                journey.status === "Completed" && journey.isSafe === true;
        }

        if (journey.hadEmergency === undefined) {
            patch.hadEmergency =
                journey.status === "Emergency" || journey.isEmergency === true;
        }

        if (!Object.keys(patch).length) continue;

        updated += 1;

        if (APPLY) {
            await Journey.updateOne({ _id: journey._id }, { $set: patch });
        }
    }

    log(`Journeys needing backfill : ${journeys.length}`);
    log(`Journeys ${APPLY ? "updated" : "that WOULD update"} : ${updated}`);
};

// ==========================================
// Longest Day Streak From History
// ==========================================

const computeStreaksFromHistory = (safeJourneyDates) => {

    if (!safeJourneyDates.length) {
        return { currentDayStreak: 0, longestDayStreak: 0 };
    }

    // Unique calendar days, ascending.
    const days = [...new Set(
        safeJourneyDates.map((d) => new Date(d).setHours(0, 0, 0, 0))
    )].sort((a, b) => a - b);

    let longest = 1;
    let run = 1;

    for (let i = 1; i < days.length; i += 1) {

        run = daysBetween(days[i - 1], days[i]) === 1 ? run + 1 : 1;

        longest = Math.max(longest, run);
    }

    // The current streak only stands if it reaches today or yesterday.
    const gapFromToday = daysBetween(days[days.length - 1], new Date());

    return {
        currentDayStreak: gapFromToday <= 1 ? run : 0,
        longestDayStreak: longest
    };
};

// ==========================================
// Phase 2: User Stats, Levels and Badges
// ==========================================

const backfillUsers = async () => {

    const users = await User.find().select("_id badges trustScore emergencyCount guardianIds").lean();

    let updated = 0;

    for (const user of users) {

        const journeys = await Journey.find({ userId: user._id })
            .select("status isSafe safeArrivalConfirmed hadEmergency distanceMeters durationSeconds startedAt safeArrivalTime")
            .lean();

        const safeJourneys = journeys.filter((j) => j.safeArrivalConfirmed);

        const stats = {
            totalJourneys: journeys.length,
            completedJourneys: journeys.filter((j) => j.status === "Completed").length,
            emergencyJourneys: Math.max(
                journeys.filter((j) => j.hadEmergency).length,
                user.emergencyCount || 0
            ),
            cancelledJourneys: journeys.filter((j) => j.status === "Cancelled").length,
            nightJourneys: journeys.filter((j) => j.startedAt && isNightTime(j.startedAt)).length,
            totalDistanceMeters: journeys.reduce((sum, j) => sum + (j.distanceMeters || 0), 0),
            totalDurationSeconds: journeys.reduce((sum, j) => sum + (j.durationSeconds || 0), 0)
        };

        stats.averageJourneyDurationSeconds = stats.completedJourneys
            ? Math.round(stats.totalDurationSeconds / stats.completedJourneys)
            : 0;

        const { currentDayStreak, longestDayStreak } = computeStreaksFromHistory(
            safeJourneys.map((j) => j.safeArrivalTime || j.startedAt).filter(Boolean)
        );

        const patch = {
            stats,
            totalSafeJourneys: safeJourneys.length,
            currentDayStreak,
            longestDayStreak,
            // Streak history per-journey cannot be replayed exactly; seed the
            // longest run from the current value at minimum.
            longestSafetyStreak: Math.max(user.longestSafetyStreak || 0, safeJourneys.length ? 1 : 0)
        };

        updated += 1;

        if (APPLY) {

            await User.updateOne({ _id: user._id }, { $set: patch });

            // Recompute safetyLevel, legacy safetyBadge and achievement badges
            // from the freshly written values.
            const refreshed = await User.findById(user._id).lean();

            await syncDerivedState(refreshed);
        }
    }

    log(`Users ${APPLY ? "updated" : "that WOULD update"}    : ${updated}`);
};

// ==========================================
// Entry Point
// ==========================================

(async () => {

    try {

        await connectDB();

        log("=================================");
        log(APPLY ? "🚀 BACKFILL (APPLYING CHANGES)" : "🔍 BACKFILL (DRY RUN — no writes)");
        log("=================================");

        await backfillJourneys();
        await backfillUsers();

        if (!APPLY) {
            log("\nRe-run with --apply to write these changes.");
        }

        log("✅ Done");

        await mongoose.connection.close();

        process.exit(0);

    } catch (error) {

        console.error("❌ Backfill failed:", error);

        await mongoose.connection.close().catch(() => {});

        process.exit(1);
    }
})();
