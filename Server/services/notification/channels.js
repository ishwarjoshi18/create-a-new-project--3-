// Notification delivery channels (Module 6).
//
// An abstraction over the ways a notification can reach someone. It is a
// REFACTOR OF STRUCTURE, NOT OF BEHAVIOUR: the in-app channel does exactly
// what notificationService already did, FCM stays optional and inert without
// credentials, and email is a stub that reports itself as unconfigured rather
// than pretending to send.
//
// Why this exists at all: notificationService previously hard-coded "write a
// row, then call pushService". Adding email meant editing that function, and
// every future channel would too. Now a channel is a self-describing object,
// and dispatch() walks whatever is enabled.
//
// The contract, deliberately narrow:
//
//   name        — stable identifier, stored in delivery reports
//   isEnabled() — may this channel run at all
//   send(msg)   — returns { ok, skipped, reason }, NEVER throws
//
// A channel that throws would take down the notification write that already
// succeeded, so every send is wrapped.

const pushService = require("../pushService");

const { NOTIFICATION_AUDIENCE } = require("../../constants/notification");

const ok = (reason = "") => ({ ok: true, skipped: false, reason });
const skip = (reason) => ({ ok: false, skipped: true, reason });
const fail = (reason) => ({ ok: false, skipped: false, reason });

// ==========================================
// In-app
// ==========================================
//
// The channel that always works and is never disabled.
//
// It is a no-op at SEND time by design: the durable row is written by
// notificationService BEFORE any channel runs, and the socket emit happens
// there too. Both already succeeded by the time this is called, so this
// reports that fact rather than duplicating the write.
//
// Keeping it in the list matters anyway — it makes "in-app" appear in every
// delivery report, so a notification's channel record is complete rather than
// only listing the optional extras.

const inAppChannel = {
    name: "in-app",

    isEnabled: () => true,

    async send() {
        return ok("Stored and delivered over Socket.IO");
    }
};

// ==========================================
// FCM push
// ==========================================
//
// Optional. Without a service account it reports itself skipped, with the
// reason, and delivery to a closed app is simply unavailable — the in-app
// record is unaffected.

const fcmChannel = {
    name: "fcm",

    isEnabled: () => pushService.isPushConfigured(),

    async send({ audience, userId, guardianId, title, body, severity, actions, data }) {

        if (!pushService.isPushConfigured()) {
            return skip(pushService.getPushStatus().reason);
        }

        const payload = { title, body, severity, actions, data };

        const report = audience === NOTIFICATION_AUDIENCE.GUARDIAN
            ? await pushService.sendToGuardian(guardianId, payload)
            : await pushService.sendToUser(userId, payload);

        if (report.skipped) return skip(report.reason);
        if (report.sent > 0) return ok(`Delivered to ${report.sent} device(s)`);

        return fail(report.reason || "No device accepted the push");
    }
};

// ==========================================
// Email
// ==========================================
//
// A stub with an honest default, following the same rule as the virus scanner:
// an unconfigured channel reports "skipped" with a reason. It never returns
// success for a message it did not send.
//
// To implement, set EMAIL_DRIVER and fill in deliver() — the surrounding
// plumbing (recipient resolution, enablement, error containment) is done.
//
// Deliberately NOT wired into the default channel set: enabling email delivery
// for every guardian alert without the recipient asking for it would be
// unsolicited mail, and on a safety product it would also leak that a person
// is travelling to whoever can read their inbox.

const EMAIL_DRIVER = (process.env.EMAIL_DRIVER || "none").toLowerCase();

const emailChannel = {
    name: "email",

    isEnabled: () => EMAIL_DRIVER !== "none",

    async send({ to, title, body }) {

        if (EMAIL_DRIVER === "none") {
            return skip("No email driver configured (EMAIL_DRIVER=none)");
        }

        if (!to) {
            return skip("No email address on file for this recipient");
        }

        try {

            // ---- Implementation point ----
            //
            // SMTP (nodemailer), SES, Postmark, Resend — all fit here. Returns
            // failure rather than throwing, so a mail outage cannot affect the
            // notification that was already recorded.
            //
            // Example shape:
            //   await transport.sendMail({ to, subject: title, text: body })
            //   return ok(`Sent to ${to}`)

            return fail(
                `EMAIL_DRIVER="${EMAIL_DRIVER}" is set but no transport is implemented`,
            );

        } catch (error) {

            return fail(error.message);
        }
    }
};

// ==========================================
// Registry
// ==========================================

const CHANNELS = [inAppChannel, fcmChannel, emailChannel];

const byName = new Map(CHANNELS.map((channel) => [channel.name, channel]));

// The channels used when a caller does not name any.
//
// in-app and fcm only — matching today's behaviour exactly. Email is
// registered and callable but off by default, as above.
const DEFAULT_CHANNELS = ["in-app", "fcm"];

/**
 * Delivers one message across the named channels.
 *
 * Never throws. Returns { delivered, results } where results is one entry per
 * channel attempted, so an undelivered notification is diagnosable rather than
 * silently absent.
 */
const dispatch = async (message, channelNames = DEFAULT_CHANNELS) => {

    const results = {};
    let delivered = 0;

    for (const name of channelNames) {

        const channel = byName.get(name);

        if (!channel) {
            results[name] = { ok: false, skipped: true, reason: "Unknown channel" };
            continue;
        }

        if (!channel.isEnabled()) {
            const reason = name === "fcm"
                ? pushService.getPushStatus().reason
                : "Channel is not enabled";
            results[name] = { ok: false, skipped: true, reason };
            continue;
        }

        try {

            const result = await channel.send(message);
            results[name] = result;
            if (result.ok) delivered += 1;

        } catch (error) {

            // A channel must never be able to fail the notification that has
            // already been recorded.
            results[name] = { ok: false, skipped: false, reason: error.message };
        }
    }

    return { delivered, results };
};

const describeChannels = () =>
    CHANNELS.map((channel) => ({
        name: channel.name,
        enabled: channel.isEnabled(),
        default: DEFAULT_CHANNELS.includes(channel.name)
    }));

module.exports = {
    dispatch,
    describeChannels,
    DEFAULT_CHANNELS,
    inAppChannel,
    fcmChannel,
    emailChannel
};
