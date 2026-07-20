const { describeTimeOfDay, DAY_NAMES } = require("../../constants/ai");

// ==========================================
// Journey Summary Engine
// ==========================================
//
// Builds a factual post-journey debrief from the stored journey document and
// the user's context. Every "good" and "suggestion" line traces back to a
// real field.

const formatDistance = (meters) => {
    if (!meters) return "Not recorded";
    if (meters < 1000) return `${Math.round(meters)} m`;
    return `${(meters / 1000).toFixed(1)} km`;
};

const formatDuration = (seconds) => {
    if (!seconds) return "Not recorded";
    if (seconds < 60) return `${Math.round(seconds)} seconds`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m`;
};

// ==========================================
// What Went Well
// ==========================================

const buildPositives = (journey, context) => {

    const positives = [];

    if (journey.safeArrivalConfirmed) {
        positives.push("Safe arrival confirmed");
    } else if (journey.status === "Completed") {
        positives.push("Journey completed");
    }

    if (journey.hadEmergency && journey.safeArrivalConfirmed) {
        positives.push("Emergency resolved safely");
    }

    if (!journey.hadEmergency) {
        positives.push("No emergencies triggered");
    }

    if ((journey.guardianIds?.length || 0) > 0) {
        positives.push(
            `${journey.guardianIds.length} guardian${journey.guardianIds.length === 1 ? "" : "s"} kept informed`
        );
    }

    if (journey.currentLocation?.address) {
        positives.push("Live location shared throughout");
    }

    const streak = context?.user?.safetyStreak || 0;
    if (streak >= 2) {
        positives.push(`${streak} safe journeys in a row`);
    }

    return positives;
};

// ==========================================
// Suggestions
// ==========================================

const buildSuggestions = (journey, context) => {

    const suggestions = [];
    const guardianCount = context?.guardians?.count ?? 0;

    if (guardianCount === 0) {
        suggestions.push("Add a guardian — nobody is currently alerted when you travel");
    } else if (guardianCount < 2) {
        suggestions.push("Add one more guardian as a backup");
    }

    if (!journey.safeArrivalConfirmed && journey.status === "Completed") {
        suggestions.push(
            "Confirm safe arrival next time — it builds your trust score and streak"
        );
    }

    if (journey.hadEmergency) {
        suggestions.push("Review what happened and consider a safer route next time");
    }

    if (!journey.travelMode) {
        suggestions.push("Set your travel mode so SHEild can tailor safety advice");
    }

    const startedAt = new Date(journey.startedAt || journey.createdAt);
    const hour = startedAt.getHours();

    if (hour >= 22 || hour < 5) {
        suggestions.push("For night journeys, share your live location before setting off");
    }

    if (!journey.distanceMeters) {
        suggestions.push("Enable location access so distance and duration are recorded");
    }

    return suggestions.slice(0, 4);
};

// ==========================================
// Public Entry Point
// ==========================================

const buildJourneySummary = (journey, context) => {

    const startedAt = new Date(journey.startedAt || journey.createdAt);

    return {
        journeyId: journey._id,
        distance: formatDistance(journey.distanceMeters),
        distanceMeters: journey.distanceMeters || 0,
        duration: formatDuration(journey.durationSeconds),
        durationSeconds: journey.durationSeconds || 0,
        travelMode: journey.travelMode || null,
        risk: journey.riskLevel || "Unknown",
        status: journey.status,
        hadEmergency: !!journey.hadEmergency,
        route: {
            from: journey.startLocation?.address || "Unknown",
            to: journey.destination?.address || "Unknown"
        },
        startedAt: journey.startedAt || journey.createdAt,
        timeOfDay: describeTimeOfDay(startedAt.getHours()),
        dayOfWeek: DAY_NAMES[startedAt.getDay()],
        good: buildPositives(journey, context),
        suggestions: buildSuggestions(journey, context)
    };
};

module.exports = {
    buildJourneySummary,
    formatDistance,
    formatDuration
};
