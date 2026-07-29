// Media upload orchestration and validation.
//
// The single path bytes take from a request to storage. Every Module 8 control
// lives here, in the order that matters:
//
//   1. size          — cheapest check, before anything is inspected
//   2. filename      — forbidden extensions rejected on the ORIGINAL name
//   3. magic bytes   — the file's actual type, ignoring the claimed one
//   4. executables   — explicit signature check, belt and braces
//   5. checksum      — de-duplication and integrity
//   6. store         — key is server-generated, so traversal is impossible
//   7. scan          — after storing, never blocking the response
//
// The ordering is deliberate: nothing expensive runs until the cheap checks
// have passed, and nothing is written until every check has.

const crypto = require("crypto");
const path = require("path");

const Media = require("../models/Media");

const ApiError = require("../utils/ApiError");

const { getStorage } = require("./storage");
const virusScanner = require("./virusScanner");

const {
    ACCEPTED_TYPES,
    ACCEPTED_MIMES,
    MIME_ALIASES,
    EXECUTABLE_MAGIC,
    FORBIDDEN_EXTENSIONS,
    MIN_UPLOAD_BYTES,
    SNIFF_BYTES,
    kindForMime,
    maxBytesForMime
} = require("../constants/media");

// ==========================================
// Filename handling
// ==========================================

/**
 * Reduces an uploaded filename to something safe to STORE AND DISPLAY.
 *
 * This value never reaches the filesystem — the storage key is generated
 * independently — so this is about what gets rendered back into a page, not
 * about path safety. Angle brackets and quotes are stripped because the name
 * is echoed into the media viewer, and a filename is a classic stored-XSS
 * vector that people forget is user input.
 */
const sanitiseFilename = (name) => {

    if (typeof name !== "string") return "";

    return name
        // Take the basename twice, for both separator conventions: a browser
        // on Windows can submit a full path.
        .split(/[/\\]/)
        .pop()
        .replace(/[\0<>"'`;|&$(){}[\]]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
};

/**
 * Rejects filenames whose extension must never be served back, regardless of
 * what the bytes contain.
 *
 * Runs alongside the magic-byte check rather than instead of it. A polyglot
 * file — valid GIF header, PHP payload after it — passes a content sniff but
 * is lethal if stored as .php on a server that executes it. The two checks
 * defend against different attacks.
 */
const assertFilenameAllowed = (name) => {

    const safe = sanitiseFilename(name);

    if (!safe) return "";

    const extension = path.extname(safe).toLowerCase();

    if (FORBIDDEN_EXTENSIONS.includes(extension)) {
        throw ApiError.badRequest(
            "That file type isn't allowed",
            [`${extension} files cannot be uploaded`],
        );
    }

    // Double extensions ("photo.php.jpg") are how upload filters get bypassed
    // when a downstream server resolves the FIRST one it recognises.
    const parts = safe.toLowerCase().split(".");

    if (parts.length > 2) {
        for (const part of parts.slice(1, -1)) {
            if (FORBIDDEN_EXTENSIONS.includes(`.${part}`)) {
                throw ApiError.badRequest(
                    "That filename isn't allowed",
                    ["Filenames with a second, executable extension are rejected"],
                );
            }
        }
    }

    return safe;
};

// ==========================================
// Content sniffing
// ==========================================

const startsWith = (buffer, bytes, offset = 0) => {

    if (buffer.length < offset + bytes.length) return false;

    for (let i = 0; i < bytes.length; i += 1) {
        if (buffer[offset + i] !== bytes[i]) return false;
    }

    return true;
};

/**
 * Determines a file's REAL type from its leading bytes.
 *
 * The Content-Type header and the extension are both supplied by the client
 * and both trivially forged. This is the only check that looks at what the
 * file actually is.
 */
const sniffMime = (buffer) => {

    for (const [mime, spec] of Object.entries(ACCEPTED_TYPES)) {

        const prefixOk = !spec.magic?.length
            || spec.magic.some((bytes) => startsWith(buffer, bytes));

        if (!prefixOk) continue;

        // Container formats need a second marker further in: RIFF alone is
        // both WAV and WEBP, and an MP4 box only identifies itself at offset 4.
        if (spec.magicAt4?.length && !spec.magicAt4.some((b) => startsWith(buffer, b, 4))) continue;
        if (spec.magicAt8?.length && !spec.magicAt8.some((b) => startsWith(buffer, b, 8))) continue;

        return mime;
    }

    return null;
};

/**
 * Explicit executable check.
 *
 * The allow-list above already means an executable cannot be identified as an
 * accepted type, so reaching this with a match would mean the allow-list has a
 * hole. It runs anyway, because "this cannot happen" is exactly the assumption
 * that fails, and the cost is comparing a handful of bytes.
 */
const assertNotExecutable = (buffer) => {

    for (const signature of EXECUTABLE_MAGIC) {
        if (startsWith(buffer, signature.bytes)) {
            throw ApiError.badRequest(
                "Executable files cannot be uploaded",
                [`Detected ${signature.name} signature`],
            );
        }
    }
};

// ==========================================
// Validation
// ==========================================

/**
 * Runs every pre-storage check and returns the resolved, trustworthy metadata.
 *
 * Throws ApiError on the first failure, so the caller never has to interpret a
 * partial result.
 */
const validateUpload = (file) => {

    if (!file || !Buffer.isBuffer(file.buffer)) {
        throw ApiError.badRequest("No file was uploaded");
    }

    const { buffer } = file;

    // ---- 1. Size ----
    if (buffer.length < MIN_UPLOAD_BYTES) {
        throw ApiError.badRequest("That file is empty or truncated");
    }

    // ---- 2. Filename ----
    const originalName = assertFilenameAllowed(file.originalname);

    // ---- 3. Executables ----
    assertNotExecutable(buffer.subarray(0, SNIFF_BYTES));

    // ---- 4. Real content type ----
    const sniffed = sniffMime(buffer.subarray(0, SNIFF_BYTES));

    if (!sniffed) {
        throw ApiError.badRequest(
            "That file type isn't supported",
            ["Accepted formats: JPEG, PNG, WEBP, MP3, WAV, M4A"],
        );
    }

    // ---- 5. Claimed vs actual ----
    //
    // Not fatal on its own — browsers genuinely disagree about MIME types for
    // the same file — but a claim that contradicts the bytes after aliasing is
    // a deliberate mismatch, not a browser quirk.
    const claimedRaw = (file.mimetype || "").toLowerCase();
    const claimed = MIME_ALIASES[claimedRaw] || claimedRaw;

    if (claimed && ACCEPTED_MIMES.includes(claimed) && claimed !== sniffed) {
        throw ApiError.badRequest(
            "That file's contents don't match its type",
            [`Declared ${claimedRaw}, but the file is ${sniffed}`],
        );
    }

    // ---- 6. Per-type size ceiling ----
    const limit = maxBytesForMime(sniffed);

    if (buffer.length > limit) {
        throw ApiError.badRequest(
            `That file is too large (max ${Math.round(limit / (1024 * 1024))} MB)`,
        );
    }

    return {
        buffer,
        mime: sniffed,
        kind: kindForMime(sniffed),
        size: buffer.length,
        originalName,
        checksum: crypto.createHash("sha256").update(buffer).digest("hex")
    };
};

// ==========================================
// De-duplication
// ==========================================
//
// Scoped per uploader. Two users legitimately reporting the same hazard from
// the same photo should each get a record; the same user uploading the same
// file twice should not consume storage twice.

const findDuplicate = (userId, checksum) =>
    Media.findOne({ uploadedBy: userId, checksum, deletedAt: null });

// ==========================================
// Upload
// ==========================================

/**
 * Validates, stores and records one file.
 *
 * Returns { media, duplicate } — `duplicate` is true when an identical file
 * from this user already existed and was reused rather than stored again.
 */
const uploadFile = async (file, { userId, prefix = "incidents" }) => {

    const validated = validateUpload(file);

    const existing = await findDuplicate(userId, validated.checksum);

    if (existing) {
        return { media: existing, duplicate: true };
    }

    const storage = getStorage();

    const stored = await storage.save(validated.buffer, {
        mime: validated.mime,
        prefix
    });

    let media;

    try {

        media = await Media.create({
            key: stored.key,
            url: stored.url,
            kind: validated.kind,
            mime: validated.mime,
            size: stored.size ?? validated.size,
            checksum: validated.checksum,
            originalName: validated.originalName,
            uploadedBy: userId,
            driver: storage.name,
            uploadedAt: new Date()
        });

    } catch (error) {

        // The bytes are already in storage. Leaving them there with no row
        // pointing at them is an orphan nobody will ever clean up, so the
        // write is rolled back.
        await storage.remove(stored.key).catch(() => {});
        throw error;
    }

    // ---- 7. Scan, after storing ----
    //
    // Deliberately not awaited. A scanner takes seconds; a woman reporting
    // harassment should not wait for one. The row already exists with
    // scanStatus "pending", and the result updates it in place.
    void scanAndRecord(media._id, validated.buffer, validated.mime);

    return { media, duplicate: false };
};

/**
 * Runs the scanner and records the verdict. An infected file is removed from
 * storage immediately and its row is soft-deleted, so the URL stops resolving
 * even though the audit record survives.
 */
const scanAndRecord = async (mediaId, buffer, mime) => {

    try {

        const verdict = await virusScanner.scan(buffer, mime);

        const update = {
            scanStatus: verdict.status,
            scanReport: String(verdict.report || "").slice(0, 500)
        };

        if (verdict.status === "infected") {

            const media = await Media.findById(mediaId).lean();

            if (media) {
                await getStorage().remove(media.key).catch(() => {});
                update.deletedAt = new Date();
            }

            console.error(`🦠 Infected upload quarantined: ${mediaId} — ${verdict.report}`);
        }

        await Media.updateOne({ _id: mediaId }, { $set: update });

    } catch (error) {

        await Media.updateOne(
            { _id: mediaId },
            { $set: { scanStatus: "error", scanReport: error.message.slice(0, 500) } },
        ).catch(() => {});
    }
};

// ==========================================
// Reads and deletes
// ==========================================

const findOwned = async (mediaId, userId) => {

    const media = await Media.findOne({
        _id: mediaId,
        uploadedBy: userId,
        deletedAt: null
    });

    if (!media) {
        throw ApiError.notFound("Media not found");
    }

    return media;
};

/**
 * Resolves a list of media ids the caller owns.
 *
 * Used when attaching media to an incident: it verifies in one query that
 * every id exists AND belongs to the caller, so a report cannot be decorated
 * with somebody else's photographs.
 */
const resolveOwnedMedia = async (mediaIds, userId) => {

    if (!Array.isArray(mediaIds) || !mediaIds.length) return [];

    const media = await Media.find({
        _id: { $in: mediaIds },
        uploadedBy: userId,
        deletedAt: null
    }).lean();

    if (media.length !== mediaIds.length) {
        throw ApiError.badRequest("One or more attachments could not be found");
    }

    return media;
};

const deleteMedia = async (mediaId, userId) => {

    const media = await findOwned(mediaId, userId);

    await getStorage().remove(media.key).catch(() => {});

    // Soft-deleted: the row is the record that an upload happened, which
    // moderation may need after the bytes are gone.
    media.deletedAt = new Date();
    await media.save();

    return media;
};

const setDuration = async (mediaId, userId, durationSeconds) => {

    const media = await findOwned(mediaId, userId);

    const seconds = Number(durationSeconds);

    // Bounded: a wrong duration is cosmetic, but an unbounded number from a
    // client is still a number from a client.
    if (Number.isFinite(seconds) && seconds >= 0 && seconds <= 24 * 3600) {
        media.durationSeconds = Math.round(seconds * 10) / 10;
        await media.save();
    }

    return media;
};

module.exports = {
    uploadFile,
    validateUpload,
    sniffMime,
    sanitiseFilename,
    assertFilenameAllowed,
    assertNotExecutable,
    findDuplicate,
    resolveOwnedMedia,
    findOwned,
    deleteMedia,
    setDuration
};
