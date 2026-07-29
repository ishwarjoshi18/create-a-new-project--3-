// Firebase Admin initialisation.
//
// Used for ONE thing: sending Firebase Cloud Messaging pushes to registered
// devices. It is not an authentication layer — the SHEild backend remains the
// only source of JWTs, roles and sessions, exactly as before.
//
// Credentials are optional by design. Without them the whole notification
// system still works: rows are written to MongoDB, the in-app inbox and the
// socket fan-out are unaffected, and only the OS-level push is skipped. That
// keeps local development and CI running without a service account, and means
// a revoked key degrades delivery instead of taking the API down.
//
// Provide credentials in EITHER form:
//
//   FIREBASE_SERVICE_ACCOUNT       — the service account JSON, inline. Handy on
//                                    hosts that only offer env vars. Base64 is
//                                    also accepted.
//   FIREBASE_SERVICE_ACCOUNT_PATH  — path to the downloaded .json file.
//
// Firebase Console -> Project settings -> Service accounts -> Generate new
// private key. This file is a SECRET (unlike the VITE_FIREBASE_* values, which
// are public by design) and must never be committed or shipped to the browser.

const fs = require("fs");
const path = require("path");

const admin = require("firebase-admin");

let app = null;
let messaging = null;
let initialised = false;
let unavailableReason = "";

// ==========================================
// Credential loading
// ==========================================

const parseServiceAccount = (raw) => {

    const text = raw.trim();

    // Base64 is accepted because a JSON blob with newlines in a private key is
    // hostile to most dashboard env-var editors.
    const json = text.startsWith("{")
        ? text
        : Buffer.from(text, "base64").toString("utf8");

    return JSON.parse(json);
};

const loadServiceAccount = () => {

    const inline = process.env.FIREBASE_SERVICE_ACCOUNT;

    if (inline && inline.trim()) {
        return parseServiceAccount(inline);
    }

    const file = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

    if (file && file.trim()) {

        const resolved = path.isAbsolute(file)
            ? file
            : path.resolve(__dirname, "..", file);

        if (!fs.existsSync(resolved)) {
            throw new Error(`Service account file not found at ${resolved}`);
        }

        return JSON.parse(fs.readFileSync(resolved, "utf8"));
    }

    return null;
};

// ==========================================
// Init
// ==========================================
//
// Lazy and memoised: called on the first push attempt rather than at import
// time, so requiring this module can never throw during startup.

const initFirebaseAdmin = () => {

    if (initialised) return app;

    initialised = true;

    try {

        const serviceAccount = loadServiceAccount();

        if (!serviceAccount) {

            unavailableReason =
                "No Firebase service account configured (set FIREBASE_SERVICE_ACCOUNT or FIREBASE_SERVICE_ACCOUNT_PATH). Push delivery is disabled; notifications are still saved and shown in-app.";

            // Said out loud at startup. Silently degrading to "no pushes ever"
            // is exactly the failure an operator would not notice until an SOS
            // did not arrive.
            console.warn("🔕 Firebase Admin : not configured — push delivery disabled");

            return null;
        }

        // Reuse an app initialised elsewhere (tests, a second import) rather
        // than throwing "app already exists".
        app = admin.apps.length
            ? admin.app()
            : admin.initializeApp({
                credential: admin.credential.cert(serviceAccount)
            });

        messaging = admin.messaging(app);

        console.log(
            "🔔 Firebase Admin : ready (project",
            serviceAccount.project_id + ")"
        );

        return app;

    } catch (error) {

        // A malformed key must not stop the server from serving requests.
        unavailableReason = `Firebase Admin failed to initialise: ${error.message}`;
        console.error("⚠️  " + unavailableReason);

        app = null;
        messaging = null;

        return null;
    }
};

const getMessaging = () => {

    initFirebaseAdmin();

    return messaging;
};

const isPushConfigured = () => !!getMessaging();

const getPushStatus = () => ({
    configured: isPushConfigured(),
    reason: isPushConfigured() ? "" : unavailableReason
});

module.exports = {
    initFirebaseAdmin,
    getMessaging,
    isPushConfigured,
    getPushStatus
};
