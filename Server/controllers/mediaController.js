const Media = require("../models/Media");

const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");

const mediaService = require("../services/mediaService");
const virusScanner = require("../services/virusScanner");

const { describeStorage } = require("../services/storage");
const { isObjectId, normalizeText } = require("../validators/rules");

const {
    ACCEPTED_MIMES,
    MAX_IMAGE_BYTES,
    MAX_AUDIO_BYTES,
    MAX_FILES_PER_REQUEST
} = require("../constants/media");

// ==========================================
// POST /api/media/upload
// ==========================================
//
// Uploads one file and returns its record. The client then attaches the
// returned id to an incident — a two-step flow rather than a single multipart
// incident POST, because it lets the upload show progress and fail
// independently of the report itself. Losing a typed description because a
// photo failed to upload would be the worst possible moment for it.

const uploadSingle = asyncHandler(async (req, res) => {

    if (!req.file) {
        throw ApiError.badRequest("No file was uploaded");
    }

    const { media, duplicate } = await mediaService.uploadFile(req.file, {
        userId: req.user.id,
        prefix: normalizeText(req.body?.prefix) || "incidents"
    });

    return sendSuccess(res, {
        status: duplicate ? 200 : 201,
        message: duplicate
            ? "This file was already uploaded"
            : "File Uploaded Successfully",
        data: {
            media: Media.toClient(media),
            // Reported so the UI can say "already attached" rather than
            // silently showing what looks like a second copy.
            duplicate
        }
    });
});

// ==========================================
// POST /api/media/upload-many
// ==========================================
//
// Each file succeeds or fails independently. One rejected file must not
// discard the ones that were fine — the caller gets both lists and decides.

const uploadMany = asyncHandler(async (req, res) => {

    const files = Array.isArray(req.files) ? req.files : [];

    if (!files.length) {
        throw ApiError.badRequest("No files were uploaded");
    }

    const uploaded = [];
    const rejected = [];

    for (const file of files) {
        try {
            const { media, duplicate } = await mediaService.uploadFile(file, {
                userId: req.user.id,
                prefix: normalizeText(req.body?.prefix) || "incidents"
            });
            uploaded.push({ ...Media.toClient(media), duplicate });
        } catch (error) {
            rejected.push({
                name: mediaService.sanitiseFilename(file.originalname),
                reason: error.isOperational ? error.message : "Upload failed"
            });
        }
    }

    return sendSuccess(res, {
        status: uploaded.length ? 201 : 400,
        message: rejected.length
            ? `${uploaded.length} uploaded, ${rejected.length} rejected`
            : "Files Uploaded Successfully",
        data: { uploaded, rejected }
    });
});

// ==========================================
// GET /api/media/mine
// ==========================================

const getMyMedia = asyncHandler(async (req, res) => {

    const limit = Math.min(Number(req.query.limit) || 50, 100);

    const media = await Media.find({ uploadedBy: req.user.id, deletedAt: null })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

    return sendSuccess(res, {
        data: {
            total: media.length,
            media: media.map(Media.toClient)
        }
    });
});

// ==========================================
// PUT /api/media/:id/duration
// ==========================================
//
// Audio duration is reported by the client, because determining it
// server-side would mean decoding the file (ffmpeg, or a format parser per
// codec) for a display-only value. The browser has already decoded it to play
// it, so it is the cheapest correct source. Bounded and owner-scoped in the
// service.

const setDuration = asyncHandler(async (req, res) => {

    if (!isObjectId(req.params.id)) {
        throw ApiError.badRequest("Invalid media ID");
    }

    const media = await mediaService.setDuration(
        req.params.id,
        req.user.id,
        req.body?.durationSeconds,
    );

    return sendSuccess(res, {
        message: "Duration Recorded",
        data: { media: Media.toClient(media) }
    });
});

// ==========================================
// DELETE /api/media/:id
// ==========================================

const deleteMedia = asyncHandler(async (req, res) => {

    if (!isObjectId(req.params.id)) {
        throw ApiError.badRequest("Invalid media ID");
    }

    const media = await mediaService.deleteMedia(req.params.id, req.user.id);

    return sendSuccess(res, {
        message: "Media Deleted",
        data: { mediaId: String(media._id) }
    });
});

// ==========================================
// GET /api/media/config
// ==========================================
//
// What the client needs to build an accurate upload UI — accepted types and
// real limits — plus an honest statement of which controls are actually
// active. The scanner note in particular is surfaced rather than hidden: a
// deployment with no scanner should know it.

const getConfig = asyncHandler(async (req, res) =>
    sendSuccess(res, {
        data: {
            acceptedMimes: ACCEPTED_MIMES,
            maxImageBytes: MAX_IMAGE_BYTES,
            maxAudioBytes: MAX_AUDIO_BYTES,
            maxFilesPerRequest: MAX_FILES_PER_REQUEST,
            storage: describeStorage(),
            scanner: virusScanner.describeScanner()
        }
    })
);

module.exports = {
    uploadSingle,
    uploadMany,
    getMyMedia,
    setDuration,
    deleteMedia,
    getConfig
};
