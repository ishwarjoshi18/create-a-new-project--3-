// Background job scheduler.
//
// node-cron rather than BullMQ: BullMQ needs Redis, and this workload is a
// single once-a-minute sweep of a small, indexed query — not a queue with
// retries, priorities and fan-out workers. Adding Redis to the deployment to
// run one cron expression would be cost without benefit. If the workload ever
// grows (per-user schedules, retry semantics, multiple workers), swapping this
// module for a BullMQ producer is the only change needed: everything downstream
// already goes through jobs/journeyReminders.
//
// Started from server.js AFTER the database connects, so a tick can never fire
// against a closed connection.

const cron = require("node-cron");

const { sweepActiveJourneys } = require("./journeyReminders");
const { sweepStaleJourneys, AUTO_CLOSE_HOURS } = require("./journeyAutoClose");

// Every minute. The reminder intervals themselves are minutes-to-tens-of-
// minutes, so this is the coarsest tick that still lands a reminder within a
// minute of when it is due.
const SWEEP_EXPRESSION = process.env.REMINDER_CRON || "* * * * *";

// Overlap guard. A sweep that runs long (a slow FCM round-trip on a large
// circle) must not have the next tick start on top of it — two concurrent
// sweeps would race on the same journeys. The conditional updates in
// journeyReminders make that safe, but skipping is cheaper than colliding.
let running = false;

let task = null;

// ==========================================
// Auto-close (Module 5)
// ==========================================
//
// Hourly, not every minute. The threshold is measured in HOURS, so a
// minute-by-minute sweep would run sixty times more often than it can possibly
// find anything new — pure load for no benefit.

const AUTO_CLOSE_EXPRESSION = process.env.AUTO_CLOSE_CRON || "7 * * * *";

let autoCloseRunning = false;
let autoCloseTask = null;

const runAutoClose = async () => {

    if (autoCloseRunning) return;

    autoCloseRunning = true;

    try {

        const tally = await sweepStaleJourneys();

        // Closing somebody's journey is a significant action, so it is always
        // logged when it happens — unlike the reminder sweep, which stays
        // quiet on an idle server.
        if (tally.closed || tally.failed) {
            console.log(
                `🔒 Auto-close: ${tally.closed} journey(s) closed after ${AUTO_CLOSE_HOURS}h of silence` +
                (tally.failed ? ` · ${tally.failed} failed` : ""),
            );
        }

    } catch (error) {

        console.error("❌ Auto-close sweep crashed:", error.message);

    } finally {

        autoCloseRunning = false;
    }
};

const runSweep = async () => {

    if (running) {
        console.warn("⏭️  Reminder sweep still running; skipping this tick");
        return;
    }

    running = true;

    try {

        const tally = await sweepActiveJourneys();

        // Only logged when something actually happened, so an idle server does
        // not write a line every minute forever.
        if (tally.safetyChecks || tally.escalations || tally.arrivalReminders || tally.failed) {
            console.log(
                `🔔 Reminders: ${tally.scanned} active · ` +
                `${tally.safetyChecks} check-in · ` +
                `${tally.escalations} escalated · ` +
                `${tally.arrivalReminders} arrival` +
                (tally.failed ? ` · ${tally.failed} failed` : "")
            );
        }

    } catch (error) {

        // sweepActiveJourneys already swallows per-journey failures; this is
        // the last resort so a scheduler crash can never take the process down.
        console.error("❌ Reminder sweep crashed:", error.message);

    } finally {

        running = false;
    }
};

// ==========================================
// Public API
// ==========================================

const startScheduler = () => {

    if (task) return task;

    // An opt-out for environments that should not send anything: a second
    // instance behind a load balancer, a staging copy pointed at production
    // data, or a test run.
    if (process.env.DISABLE_SCHEDULER === "true" || process.env.NODE_ENV === "test") {
        console.log("⏸️  Scheduler : disabled");
        return null;
    }

    if (!cron.validate(SWEEP_EXPRESSION)) {
        console.error(
            `❌ Invalid REMINDER_CRON expression "${SWEEP_EXPRESSION}". Scheduler not started.`
        );
        return null;
    }

    task = cron.schedule(SWEEP_EXPRESSION, runSweep);

    console.log(`⏰ Scheduler : journey reminders (${SWEEP_EXPRESSION})`);

    if (cron.validate(AUTO_CLOSE_EXPRESSION)) {
        autoCloseTask = cron.schedule(AUTO_CLOSE_EXPRESSION, runAutoClose);
        console.log(
            `🔒 Scheduler : auto-close after ${AUTO_CLOSE_HOURS}h silence (${AUTO_CLOSE_EXPRESSION})`,
        );
    } else {
        console.error(
            `❌ Invalid AUTO_CLOSE_CRON "${AUTO_CLOSE_EXPRESSION}". Auto-close not started.`,
        );
    }

    return task;
};

const stopScheduler = async () => {

    // node-cron 4 returns a promise from stop(); awaiting it lets an in-flight
    // tick finish before the Mongo pool closes underneath it.
    if (autoCloseTask) {
        await autoCloseTask.stop();
        autoCloseTask = null;
    }

    if (!task) return;

    await task.stop();

    task = null;
};

module.exports = {
    startScheduler,
    stopScheduler,
    runSweep,
    runAutoClose
};
