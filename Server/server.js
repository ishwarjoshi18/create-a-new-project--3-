require("dotenv").config();

const http = require("http");
const mongoose = require("mongoose");

const app = require("./app");
const connectDB = require("./config/db");
const { initRealtime, closeRealtime } = require("./realtime");
const { startScheduler, stopScheduler } = require("./jobs/scheduler");
const { initFirebaseAdmin } = require("./config/firebaseAdmin");
const { initStorage } = require("./services/storage");

const PORT = process.env.PORT || 5000;

// Startup guard: the app cannot sign or verify tokens without this.
const REQUIRED_ENV = ["MONGO_URI", "JWT_SECRET"];

const assertEnv = () => {

    const missing = REQUIRED_ENV.filter((key) => !process.env[key]);

    if (missing.length) {
        throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }
};

// ==========================================
// Connect Database & Start Server
// ==========================================

const startServer = async () => {

    try {

        assertEnv();

        await connectDB();

        // The Express app is unchanged; it is now mounted on an explicit HTTP
        // server so Socket.IO can share the same port and the same origin as
        // the REST API.
        const server = http.createServer(app);

        initRealtime(server);

        // Push credentials are optional: without them the notification system
        // still records and displays everything, it just cannot reach a closed
        // app. Initialised here so the outcome is reported once at startup
        // rather than discovered on the first SOS.
        initFirebaseAdmin();

        // Media storage. Reports the active driver and any misconfiguration
        // now, rather than on the first upload attempt.
        await initStorage();

        // Journey safety check-ins, missed-check-in escalation and ETA
        // reminders. Started after connectDB so a tick can never fire against
        // a closed connection.
        startScheduler();

        server.listen(PORT, () => {
            console.log("=================================");
            console.log("🚀 SHEild Backend Started");
            console.log(`🌐 Server : http://localhost:${PORT}`);
            console.log(`🧩 Env    : ${process.env.NODE_ENV || "development"}`);
            console.log("=================================");
        });

        registerShutdownHooks(server);

    } catch (error) {

        console.error("❌ Failed to Start Server");
        console.error(error.message);

        process.exit(1);
    }
};

// ==========================================
// Graceful Shutdown
// ==========================================
//
// Stops accepting new connections, then closes the Mongo pool, so in-flight
// requests are not cut off mid-write on redeploy.

const registerShutdownHooks = (server) => {

    const shutdown = async (signal) => {

        console.log(`\n${signal} received. Shutting down gracefully...`);

        // Stopped before the Mongo pool closes, so an in-flight sweep is not
        // cut off mid-write.
        await stopScheduler();

        // Open sockets keep the HTTP server alive, so they are closed first or
        // server.close() would never fire its callback.
        await closeRealtime();

        server.close(async () => {
            await mongoose.connection.close(false);
            console.log("✅ Connections closed");
            process.exit(0);
        });

        // Don't hang forever if a socket refuses to close.
        setTimeout(() => process.exit(1), 10000).unref();
    };

    ["SIGINT", "SIGTERM"].forEach((signal) =>
        process.on(signal, () => shutdown(signal))
    );

    process.on("unhandledRejection", (reason) => {
        console.error("❌ Unhandled Promise Rejection:", reason);
        shutdown("unhandledRejection");
    });

    process.on("uncaughtException", (error) => {
        console.error("❌ Uncaught Exception:", error);
        process.exit(1);
    });
};

startServer();
