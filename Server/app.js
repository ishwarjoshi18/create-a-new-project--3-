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
const notificationRoutes = require("./routes/notificationRoutes");
const timelineRoutes = require("./routes/timelineRoutes");
const incidentRoutes = require("./routes/incidentRoutes");
const mediaRoutes = require("./routes/mediaRoutes");
const adminRoutes = require("./routes/adminRoutes");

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
// Uploaded Media (local storage driver only)
// ==========================================
//
// Serves the local adapter's upload directory. Mounted only when that driver
// is active — with S3 or Cloudinary the bytes are not on this disk and this
// route would be dead weight.
//
// The headers here are the whole security story for user-uploaded content, and
// each one is load-bearing:
//
//   X-Content-Type-Options: nosniff
//       Without it a browser may sniff a file's contents and decide a .jpg is
//       really HTML, then run the script inside it. This is the single most
//       important header on a user-upload route.
//
//   Content-Disposition: inline; filename=""
//       Empty filename. The stored key is server-generated, but stating it
//       explicitly stops any downstream layer inventing one from user input.
//
//   Content-Security-Policy: sandbox
//       Belt and braces. Even if a file somehow renders as a document, it runs
//       with no script execution, no forms and a null origin — so it cannot
//       reach cookies or the API.
//
//   dotfiles: deny / index: false
//       No directory listings, no serving .anything.
//
// express.static resolves paths against the root and rejects traversal itself;
// the storage adapter separately guarantees keys contain no traversal in the
// first place.

const { STORAGE_DRIVER, LOCAL_PUBLIC_PATH, LOCAL_UPLOAD_DIR } = require("./constants/media");

if (STORAGE_DRIVER === "local") {

    const path = require("path");

    const uploadRoot = path.isAbsolute(LOCAL_UPLOAD_DIR)
        ? LOCAL_UPLOAD_DIR
        : path.resolve(__dirname, LOCAL_UPLOAD_DIR);

    app.use(
        LOCAL_PUBLIC_PATH,
        express.static(uploadRoot, {
            dotfiles: "deny",
            index: false,
            // Keys are content-addressed and never reused, so they can be
            // cached hard.
            maxAge: "365d",
            immutable: true,
            setHeaders: (res) => {
                res.setHeader("X-Content-Type-Options", "nosniff");
                res.setHeader("Content-Disposition", 'inline; filename=""');
                res.setHeader(
                    "Content-Security-Policy",
                    "default-src 'none'; media-src 'self'; img-src 'self'; sandbox",
                );
                // helmet sets a restrictive CORP by default, which would block
                // the frontend loading these from a different port in dev.
                res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
            }
        }),
    );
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

// Timeline and summary are mounted BEFORE journeyRoutes so a guardian can read
// the timeline of a journey they protect. journeyRoutes locks everything under
// it to user tokens; Express falls through to it for every path this router
// does not match, so the existing journey API is unchanged. See
// routes/timelineRoutes.js for why there is no path collision.
app.use("/api/journey", timelineRoutes);

app.use("/api/journey", journeyRoutes);

app.use("/api/ai", aiRoutes);

app.use("/api/maps", mapsRoutes);

app.use("/api/notifications", notificationRoutes);

app.use("/api/incidents", incidentRoutes);

app.use("/api/media", mediaRoutes);

app.use("/api/admin", adminRoutes);

// ==========================================
// Error Handling (must stay last)
// ==========================================

app.use(notFoundHandler);

app.use(errorHandler);

module.exports = app;
