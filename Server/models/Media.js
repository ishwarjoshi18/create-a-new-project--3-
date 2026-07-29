const mongoose = require("mongoose");

const { MEDIA_KINDS, ACCEPTED_MIMES } = require("../constants/media");

// ==========================================
// Uploaded Media
// ==========================================
//
// A record of a stored object. The BYTES are never here — only a URL, the
// storage key needed to delete them, and the metadata needed to render and
// audit them.
//
// Base64 in MongoDB is explicitly rejected as a design: a 16 MB document cap
// against an 8 MB photo that becomes ~11 MB base64 leaves almost no headroom,
// every query that touches the document drags the payload with it, and the
// working set stops fitting in RAM. The storage layer exists precisely so this
// collection stays small.

const mediaSchema = new mongoose.Schema(
    {
        // Storage key, opaque and adapter-generated. This is what remove()
        // takes; it is never derived from a user-supplied filename.
        key: {
            type: String,
            required: true,
            unique: true,
            index: true
        },

        url: {
            type: String,
            required: true
        },

        kind: {
            type: String,
            enum: Object.values(MEDIA_KINDS),
            required: true,
            index: true
        },

        // The SNIFFED type, not the Content-Type the client claimed.
        mime: {
            type: String,
            enum: ACCEPTED_MIMES,
            required: true
        },

        size: {
            type: Number,
            required: true,
            min: 0
        },

        // SHA-256 of the file contents.
        //
        // Two jobs. It de-duplicates — re-uploading the same photo returns the
        // existing record instead of storing a second copy — and it is the
        // integrity reference if a stored object ever has to be verified.
        //
        // Indexed but deliberately NOT unique: the same photo legitimately
        // belongs to two different users' reports, and de-duplication is scoped
        // per uploader (see mediaService.findDuplicate).
        checksum: {
            type: String,
            required: true,
            index: true
        },

        // Kept for display only. Sanitised on write and never used to build a
        // path — see sanitiseFilename() in services/mediaService.js.
        originalName: {
            type: String,
            default: ""
        },

        uploadedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        // Which storage driver holds the bytes. Recorded per object because a
        // deployment can migrate drivers, and a record written under `local`
        // must still be deletable after a switch to `s3`.
        driver: {
            type: String,
            required: true
        },

        // Duration in seconds, for audio. Null when not determined — the
        // client reports it from the decoded audio element, and a value that
        // was never measured stays null rather than becoming 0.
        durationSeconds: {
            type: Number,
            default: null
        },

        // ==========================
        // Virus scanning
        // ==========================
        //
        // "pending" means no scanner is configured, which is the default. It is
        // NOT the same as "clean", and the API reports it as-is so a UI can
        // choose to withhold unscanned media. See services/virusScanner.js.

        scanStatus: {
            type: String,
            enum: ["pending", "clean", "infected", "error", "skipped"],
            default: "pending",
            index: true
        },

        scanReport: {
            type: String,
            default: ""
        },

        // Set when the object has been removed from storage but the row is
        // retained for audit. Filtered out of every read.
        deletedAt: {
            type: Date,
            default: null
        },

        uploadedAt: {
            type: Date,
            default: Date.now
        }
    },

    {
        timestamps: true
    }
);

// De-duplication lookup: "has this exact file already been uploaded by this
// user?".
mediaSchema.index({ uploadedBy: 1, checksum: 1 });

mediaSchema.statics.toClient = (media) => {

    if (!media) return null;

    return {
        _id: String(media._id),
        url: media.url,
        kind: media.kind,
        mime: media.mime,
        size: media.size,
        originalName: media.originalName || "",
        durationSeconds: media.durationSeconds ?? null,
        // Surfaced so a viewer can distinguish scanned-clean from
        // never-scanned rather than assuming the safer-sounding one.
        scanStatus: media.scanStatus,
        uploadedAt: media.uploadedAt
    };
};

module.exports = mongoose.model("Media", mediaSchema);
