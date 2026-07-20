const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const guardianRoutes = require("./routes/guardianRoutes");
const journeyRoutes = require("./routes/journeyRoutes");
const aiRoutes = require("./routes/aiRoutes");
const mapsRoutes = require("./routes/mapsRoutes");

const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");
const { sendSuccess } = require("./utils/apiResponse");

const app = express();

// ==========================================
// Middlewares
// ==========================================

app.use(helmet());

app.use(cors());

// Body size cap: these endpoints only ever carry small JSON payloads.
app.use(express.json({ limit: "100kb" }));

app.use(express.urlencoded({ extended: true, limit: "100kb" }));

if (process.env.NODE_ENV !== "test") {
    app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
}

// ==========================================
// Health Route
// ==========================================

app.get("/", (req, res) =>
    sendSuccess(res, {
        message: "🚀 SHEild Backend Running Successfully"
    })
);

// ==========================================
// API Routes
// ==========================================

app.use("/api/auth", authRoutes);

app.use("/api/user", userRoutes);

app.use("/api/guardian", guardianRoutes);

app.use("/api/journey", journeyRoutes);

app.use("/api/ai", aiRoutes);

app.use("/api/maps", mapsRoutes);

// ==========================================
// Error Handling (must stay last)
// ==========================================

app.use(notFoundHandler);

app.use(errorHandler);

module.exports = app;
