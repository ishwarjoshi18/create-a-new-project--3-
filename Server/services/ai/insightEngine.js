// ==========================================
// Dashboard Insight Engine
// ==========================================
//
// Produces short, factual observations for the dashboard AI card. Each
// insight declares the data it came from, so nothing is speculative.
//
// Insights are ranked by priority: actionable safety gaps outrank
// encouragement.

const insight = (type, priority, title, detail, action) => ({
    type,
    priority,
    title,
    detail,
    ...(action ? { action } : {})
});

const buildInsights = (context) => {

    const out = [];
    const { user, guardians, history } = context;

    // ---------- Safety gaps (highest priority) ----------

    if (guardians.count === 0) {
        out.push(insight(
            "warning",
            100,
            "No guardians yet",
            "Nobody would be alerted if you triggered an SOS. Adding one takes a moment.",
            { label: "Add a guardian", href: "/guardian" }
        ));
    } else if (guardians.count === 1) {
        out.push(insight(
            "suggestion",
            70,
            "Consider a second guardian",
            "A backup guardian means someone is always reachable.",
            { label: "Manage circle", href: "/guardian" }
        ));
    }

    if (guardians.count > 0 && guardians.registered === 0) {
        out.push(insight(
            "suggestion",
            65,
            "Your guardians haven't registered",
            `Share your SHEild ID ${user.sheildId} so they can sign in and watch your journeys.`,
            { label: "Guardian circle", href: "/guardian" }
        ));
    }

    // ---------- Trust and progress ----------

    if (user.trustScore >= 95 && user.totalSafeJourneys >= 3) {
        out.push(insight(
            "positive",
            60,
            "Your trust score is excellent",
            `${user.trustScore}/100 across ${user.totalSafeJourneys} safe journeys.`
        ));
    } else if (user.trustScore < 70) {
        out.push(insight(
            "warning",
            80,
            "Your trust score has dipped",
            `It's currently ${user.trustScore}. Confirming safe arrivals brings it back up.`
        ));
    }

    if (user.totalSafeJourneys > 0) {
        out.push(insight(
            "positive",
            50,
            `${user.totalSafeJourneys} safe journey${user.totalSafeJourneys === 1 ? "" : "s"} completed`,
            user.safetyLevel
                ? `You're at ${user.safetyLevel} level.`
                : "Keep going to reach the next safety level."
        ));
    }

    if (user.safetyStreak >= 3) {
        out.push(insight(
            "positive",
            55,
            `${user.safetyStreak} journeys in a row`,
            user.longestSafetyStreak > user.safetyStreak
                ? `Your best run is ${user.longestSafetyStreak}.`
                : "That's your best run yet."
        ));
    }

    // ---------- Behavioural patterns (needs real history) ----------

    if (history.commonTimeOfDay && history.totalJourneys >= 3) {
        out.push(insight(
            "pattern",
            40,
            `You usually travel in the ${history.commonTimeOfDay.toLowerCase()}`,
            `Based on your last ${history.totalJourneys} journeys.`
        ));
    }

    if (history.safestDay && history.totalJourneys >= 5) {
        out.push(insight(
            "pattern",
            38,
            `Your safest travel day is ${history.safestDay.day}`,
            `${history.safestDay.safeRate}% of your ${history.safestDay.day} journeys ended with a confirmed safe arrival.`
        ));
    }

    if (history.travelModes?.length && history.totalJourneys >= 3) {
        const top = history.travelModes[0];
        if (top.travelMode !== "Unknown") {
            out.push(insight(
                "pattern",
                35,
                `${top.travelMode} is your usual way to travel`,
                `${top.percentage}% of your recent journeys.`
            ));
        }
    }

    if (history.emergencyJourneys > 0) {
        out.push(insight(
            "warning",
            75,
            `${history.emergencyJourneys} emergenc${history.emergencyJourneys === 1 ? "y" : "ies"} in recent journeys`,
            "Review your usual routes and travel times where possible."
        ));
    }

    // ---------- Onboarding ----------
    //
    // Shown whenever there is no journey history at all, not only when no
    // other insight fired — a new user with no guardians should still be
    // told how to get started.

    if (history.totalJourneys === 0) {
        out.push(insight(
            "suggestion",
            90,
            "Start your first journey",
            "Once you travel with SHEild, you'll see personalised safety insights here.",
            { label: "Start a journey", href: "/start-journey" }
        ));
    }

    if (!out.length) {
        out.push(insight(
            "suggestion",
            10,
            "You're all set",
            "Your circle is in place and your safety record looks healthy."
        ));
    }

    return out.sort((a, b) => b.priority - a.priority);
};

module.exports = {
    buildInsights
};
