const mongoose = require("mongoose");

// ==========================================
// MongoDB Connection
// ==========================================
//
// Note: the connection string is never logged, it carries credentials.
// Failures are thrown rather than exiting here, so that startup teardown
// lives in exactly one place (server.js).

const connectDB = async () => {

    const uri = process.env.MONGO_URI;

    if (!uri) {
        throw new Error("MONGO_URI is not defined. Check your .env file.");
    }

    // Fail fast instead of buffering queries for 30s when Mongo is unreachable.
    mongoose.set("strictQuery", true);

    const conn = await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 10000
    });

    console.log("✅ MongoDB Connected:", conn.connection.host);

    mongoose.connection.on("error", (error) => {
        console.error("❌ MongoDB Connection Error:", error.message);
    });

    mongoose.connection.on("disconnected", () => {
        console.warn("⚠️  MongoDB Disconnected");
    });

    return conn;
};

module.exports = connectDB;
