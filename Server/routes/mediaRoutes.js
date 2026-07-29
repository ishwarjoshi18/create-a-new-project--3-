const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/authMiddleware");
const { ROLES } = require("../utils/token");
const { uploadLimiter } = require("../middleware/rateLimiter");
const { single, many, handleUploadErrors } = require("../middleware/upload");

const {
    uploadSingle,
    uploadMany,
    getMyMedia,
    setDuration,
    deleteMedia,
    getConfig
} = require("../controllers/mediaController");

// ==========================================
// Media Routes
// ==========================================
//
// User tokens only. Uploading is attributable by design — anonymity on an
// incident report hides the author from other USERS, it does not make the
// upload itself unattributable, which is what keeps abuse handleable.
//
// Middleware order matters here:
//   authMiddleware  — reject anonymous callers before buffering megabytes
//   uploadLimiter   — throttle before multer allocates memory
//   single/many     — multer parses the body
//   handleUploadErrors — translate multer's error class into ApiError

router.use(authMiddleware, requireRole(ROLES.USER));

// Client-facing limits and the honest state of storage/scanning.
router.get("/config", getConfig);

router.get("/mine", getMyMedia);

router.post("/upload", uploadLimiter, single, handleUploadErrors, uploadSingle);

router.post("/upload-many", uploadLimiter, many, handleUploadErrors, uploadMany);

router.put("/:id/duration", setDuration);

router.delete("/:id", deleteMedia);

module.exports = router;
