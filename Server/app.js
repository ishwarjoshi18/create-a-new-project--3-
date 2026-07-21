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
const { apiLimiter } = require("./middleware/rateLimiter");
const { sendSuccess } = require("./utils/apiResponse");

const app = express();

// ==========================================
// Middlewares
// ==========================================

// Behind a reverse proxy (Render, Railway, nginx, a load balancer) every
// request arrives from the proxy's address, so without this the rate limiters
// would bucket the entire internet into one IP and lock everybody out at once.
// Set TRUST_PROXY to the number of proxies in front of this app.
if (process.env.TRUST_PROXY) {
    const hops = Number(process.env.TRUST_PROXY);
    app.set("trust proxy", Number.isFinite(hops) ? hops : process.env.TRUST_PROXY);
}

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
//
// A wide baseline throttle sits in front of everything. It is high enough that
// the app's own polling and a normal session never reach it; the tight,
// purpose-built limits live on the individual routers.

app.use("/api", apiLimiter);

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
