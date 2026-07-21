// Socket.IO real-time layer.
//
// Purely additive: no REST route, controller contract or schema changes shape
// because of this file. The HTTP API remains the source of truth and every
// screen still works with sockets unavailable — this only removes the delay
// between something happening and the other side seeing it.
//
// Rooms
// -----
// `sheild:<sheildId>` is the single channel per protected user. Both the
// traveller's own devices and every guardian linked to that sheildId join it,
// so one emit reaches the whole circle. Journey ids are not used as rooms:
// a guardian's dashboard subscribes before it knows which journey is active.

const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const Guardian = require("../models/Guardian");
const { SERVER_EVENTS, CLIENT_EVENTS, ALERT_CATEGORIES, ALERT_SEVERITIES } =
    require("./events");

let io = null;

// sheildId -> Map(socketId -> presence entry). In-memory by design: presence
// is only meaningful for the lifetime of a connection, and a restart correctly
// reports everyone as disconnected.
const presence = new Map();

const room = (sheildId) => `sheild:${sheildId}`;

// ==========================================
// Handshake
// ==========================================
//
// The same JWT the REST client already holds. Nothing new is issued, and the
// auth flow is untouched — this only reads the existing token.

const authenticate = async (socket, next) => {

    try {

        const token =
            socket.handshake.auth?.token ||
            socket.handshake.headers?.authorization?.replace(/^Bearer /, "");

        if (!token) {
            return next(new Error("Realtime auth required"));
        }

        const claims = jwt.verify(token, process.env.JWT_SECRET);

        if (claims.role === "guardian") {

            // The guardian token carries no sheildId, so the link to the
            // protected user is resolved from the guardian document.
            const guardian = await Guardian.findOne({ guardianId: claims.guardianId })
                .select("guardianId guardianName relation sheildId")
                .lean();

            if (!guardian) {
                return next(new Error("Guardian not found"));
            }

            socket.data.identity = {
                role: "guardian",
                id: String(claims.id),
                guardianId: guardian.guardianId,
                name: guardian.guardianName,
                relation: guardian.relation,
                sheildId: guardian.sheildId
            };

        } else {

            if (!claims.sheildId) {
                return next(new Error("Token is missing a SHEild ID"));
            }

            socket.data.identity = {
                role: "user",
                id: String(claims.id),
                sheildId: claims.sheildId
            };
        }

        return next();

    } catch {

        // Same opaque failure for an expired, forged or malformed token.
        return next(new Error("Realtime auth failed"));
    }
};

// ==========================================
// Presence
// ==========================================

const snapshot = (sheildId) => {

    const entries = [...(presence.get(sheildId)?.values() ?? [])];

    const guardians = entries.filter((entry) => entry.role === "guardian");

    return {
        sheildId,
        userOnline: entries.some((entry) => entry.role === "user"),
        guardiansOnline: guardians.length,
        guardians: guardians.map(({ guardianId, name, relation, connectedAt }) => ({
            guardianId,
            name,
            relation,
            connectedAt
        })),
        at: Date.now()
    };
};

const addPresence = (socket) => {

    const { sheildId, role, guardianId, name, relation } = socket.data.identity;

    if (!presence.has(sheildId)) presence.set(sheildId, new Map());

    presence.get(sheildId).set(socket.id, {
        role,
        guardianId,
        name,
        relation,
        connectedAt: Date.now()
    });
};

const removePresence = (socket) => {

    const { sheildId } = socket.data.identity;

    const forUser = presence.get(sheildId);

    if (!forUser) return;

    forUser.delete(socket.id);

    if (!forUser.size) presence.delete(sheildId);
};

// ==========================================
// Payload Hygiene
// ==========================================
//
// Anything a client sends is relayed to that user's guardians, so it is
// narrowed to known fields rather than forwarded verbatim.

const asNumber = (value) =>
    typeof value === "number" && Number.isFinite(value) ? value : null;

const asText = (value, max = 240) =>
    typeof value === "string" ? value.slice(0, max) : "";

const cleanLocation = (location) => {

    if (!location || typeof location !== "object") return null;

    const latitude = asNumber(location.latitude);
    const longitude = asNumber(location.longitude);

    if (latitude === null || longitude === null) return null;

    return { latitude, longitude, address: asText(location.address) };
};

const cleanAlert = (alert) => {

    if (!alert || typeof alert !== "object") return null;

    const title = asText(alert.title, 120);

    if (!title) return null;

    return {
        kind: asText(alert.kind, 60) || "alert",
        category: ALERT_CATEGORIES.includes(alert.category) ? alert.category : "journey",
        severity: ALERT_SEVERITIES.includes(alert.severity) ? alert.severity : "info",
        title,
        body: asText(alert.body, 400),
        journeyId: asText(alert.journeyId, 64),
        at: Date.now()
    };
};

// ==========================================
// Connection
// ==========================================

const register = (socket) => {

    const identity = socket.data.identity;
    const channel = room(identity.sheildId);

    socket.join(channel);
    addPresence(socket);

    socket.emit(SERVER_EVENTS.READY, {
        role: identity.role,
        sheildId: identity.sheildId,
        presence: snapshot(identity.sheildId)
    });

    // A guardian coming online is itself an alert the traveller should see:
    // it answers "is anyone actually watching this journey?".
    if (identity.role === "guardian") {
        socket.to(channel).emit(SERVER_EVENTS.GUARDIAN_CONNECTED, {
            guardianId: identity.guardianId,
            name: identity.name,
            relation: identity.relation,
            at: Date.now()
        });
    }

    io.to(channel).emit(SERVER_EVENTS.PRESENCE, snapshot(identity.sheildId));

    // ------------------------------------------
    // Live location
    // ------------------------------------------
    //
    // Only the traveller may publish their own position. A guardian socket
    // sending this is ignored rather than trusted.

    socket.on(CLIENT_EVENTS.LOCATION, (payload = {}) => {

        if (identity.role !== "user") return;

        const currentLocation = cleanLocation(payload.currentLocation);

        if (!currentLocation) return;

        socket.to(channel).emit(SERVER_EVENTS.JOURNEY_LOCATION, {
            journeyId: asText(payload.journeyId, 64),
            currentLocation,
            speedKmh: asNumber(payload.speedKmh),
            heading: asNumber(payload.heading),
            accuracyMeters: asNumber(payload.accuracyMeters),
            at: Date.now()
        });
    });

    // ------------------------------------------
    // Device telemetry
    // ------------------------------------------
    //
    // Battery and connection quality never reached the guardian before,
    // because the REST update-location endpoint accepts coordinates only.
    // Relayed live instead of being persisted, so no schema changes.

    socket.on(CLIENT_EVENTS.TELEMETRY, (payload = {}) => {

        if (identity.role !== "user") return;

        socket.to(channel).emit(SERVER_EVENTS.JOURNEY_TELEMETRY, {
            journeyId: asText(payload.journeyId, 64),
            batteryLevel: asNumber(payload.batteryLevel),
            batteryCharging: payload.batteryCharging === true,
            online: payload.online !== false,
            effectiveType: asText(payload.effectiveType, 12) || null,
            gpsHealthy: payload.gpsHealthy !== false,
            speedKmh: asNumber(payload.speedKmh),
            riskLevel: asText(payload.riskLevel, 16) || null,
            riskScore: asNumber(payload.riskScore),
            at: Date.now()
        });
    });

    // ------------------------------------------
    // Alerts
    // ------------------------------------------

    socket.on(CLIENT_EVENTS.ALERT, (payload = {}) => {

        const alert = cleanAlert(payload);

        if (!alert) return;

        socket.to(channel).emit(SERVER_EVENTS.ALERT, {
            ...alert,
            from: identity.role,
            fromName: identity.role === "guardian" ? identity.name : null
        });
    });

    // ------------------------------------------
    // Guardian acknowledgement
    // ------------------------------------------
    //
    // "Has a guardian actually seen this journey?" was previously unanswerable.
    // This is a socket-only signal: nothing is written, so no endpoint or
    // schema changes.

    socket.on(CLIENT_EVENTS.ACKNOWLEDGE, (payload = {}) => {

        if (identity.role !== "guardian") return;

        io.to(channel).emit(SERVER_EVENTS.GUARDIAN_ACKNOWLEDGED, {
            guardianId: identity.guardianId,
            name: identity.name,
            relation: identity.relation,
            journeyId: asText(payload.journeyId, 64),
            at: Date.now()
        });
    });

    socket.on(CLIENT_EVENTS.PRESENCE_SYNC, () => {
        socket.emit(SERVER_EVENTS.PRESENCE, snapshot(identity.sheildId));
    });

    socket.on("disconnect", () => {

        removePresence(socket);

        if (identity.role === "guardian") {
            socket.to(channel).emit(SERVER_EVENTS.GUARDIAN_DISCONNECTED, {
                guardianId: identity.guardianId,
                name: identity.name,
                at: Date.now()
            });
        }

        io.to(channel).emit(SERVER_EVENTS.PRESENCE, snapshot(identity.sheildId));
    });
};

// ==========================================
// Public API
// ==========================================

const initRealtime = (httpServer) => {

    io = new Server(httpServer, {
        // Matches the permissive CORS the REST app already uses.
        cors: { origin: true, credentials: true },
        // Long enough to survive a tunnel or a backgrounded phone tab.
        pingTimeout: 30000,
        pingInterval: 25000
    });

    io.use(authenticate);
    io.on("connection", register);

    console.log("📡 Realtime : Socket.IO attached");

    return io;
};

// Emit from a controller. A no-op before initRealtime runs (and in tests),
// so a request can never fail because the socket layer is absent.
const emitToUser = (sheildId, event, payload) => {

    if (!io || !sheildId) return;

    io.to(room(sheildId)).emit(event, { ...payload, at: Date.now() });
};

const getPresence = (sheildId) => snapshot(sheildId);

const closeRealtime = async () => {

    if (!io) return;

    await io.close();
    io = null;
    presence.clear();
};

module.exports = {
    initRealtime,
    emitToUser,
    getPresence,
    closeRealtime,
    SERVER_EVENTS
};
