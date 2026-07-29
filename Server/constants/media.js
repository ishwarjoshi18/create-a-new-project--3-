// Media upload vocabulary and limits.
//
// Shared by the upload middleware, the validator, the storage adapters and the
// client. The frontend mirrors the accept list in lib/media.ts.

// ==========================================
// Accepted types
// ==========================================
//
// Allow-list, never a block-list. A block-list of dangerous extensions is
// unbounded and always one entry behind; an allow-list of six formats is
// complete by construction.
//
// `magic` is the file's leading bytes. The Content-Type header and the
// extension are both attacker-controlled — a .exe renamed to .jpg with
// Content-Type: image/jpeg passes every check that trusts them — so the actual
// bytes are what decides. See sniffMime() in services/mediaService.js.

const IMAGE_TYPES = {
    "image/jpeg": {
        extensions: [".jpg", ".jpeg"],
        magic: [[0xFF, 0xD8, 0xFF]]
    },
    "image/png": {
        extensions: [".png"],
        magic: [[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]]
    },
    "image/webp": {
        // RIFF....WEBP — bytes 0-3 are "RIFF", 8-11 are "WEBP". The gap is the
        // file size, so this one needs an offset check rather than a prefix.
        extensions: [".webp"],
        magic: [[0x52, 0x49, 0x46, 0x46]],
        magicAt8: [[0x57, 0x45, 0x42, 0x50]]
    }
};

const AUDIO_TYPES = {
    "audio/mpeg": {
        extensions: [".mp3"],
        // ID3-tagged MP3, or a bare MPEG frame sync (0xFF 0xFB / 0xF3 / 0xF2).
        magic: [
            [0x49, 0x44, 0x33],
            [0xFF, 0xFB],
            [0xFF, 0xF3],
            [0xFF, 0xF2]
        ]
    },
    "audio/wav": {
        extensions: [".wav"],
        magic: [[0x52, 0x49, 0x46, 0x46]],
        magicAt8: [[0x57, 0x41, 0x56, 0x45]]
    },
    "audio/mp4": {
        // M4A. The ftyp box sits at offset 4, not 0.
        extensions: [".m4a"],
        magic: [],
        magicAt4: [[0x66, 0x74, 0x79, 0x70]]
    }
};

// Browsers disagree on the MIME they attach to the same file. Each of these is
// normalised to its canonical type above rather than rejected, because the
// magic-byte check is what actually decides validity.
const MIME_ALIASES = {
    "image/jpg": "image/jpeg",
    "image/pjpeg": "image/jpeg",
    "audio/mp3": "audio/mpeg",
    "audio/mpeg3": "audio/mpeg",
    "audio/x-mpeg-3": "audio/mpeg",
    "audio/wave": "audio/wav",
    "audio/x-wav": "audio/wav",
    "audio/vnd.wave": "audio/wav",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4"
};

const ACCEPTED_TYPES = { ...IMAGE_TYPES, ...AUDIO_TYPES };

const ACCEPTED_MIMES = Object.keys(ACCEPTED_TYPES);

const IMAGE_MIMES = Object.keys(IMAGE_TYPES);
const AUDIO_MIMES = Object.keys(AUDIO_TYPES);

const ACCEPTED_EXTENSIONS = Object.values(ACCEPTED_TYPES)
    .flatMap((entry) => entry.extensions);

// ==========================================
// Executable signatures
// ==========================================
//
// Belt and braces on top of the allow-list. If a payload ever reaches the
// sniffing stage that begins with one of these, something upstream has already
// failed and the upload is rejected loudly rather than stored.

const EXECUTABLE_MAGIC = [
    { name: "Windows PE/DOS", bytes: [0x4D, 0x5A] },                    // MZ
    { name: "ELF", bytes: [0x7F, 0x45, 0x4C, 0x46] },                   // .ELF
    { name: "Mach-O", bytes: [0xFE, 0xED, 0xFA, 0xCE] },
    { name: "Mach-O 64", bytes: [0xFE, 0xED, 0xFA, 0xCF] },
    { name: "Java class", bytes: [0xCA, 0xFE, 0xBA, 0xBE] },
    { name: "Shell script", bytes: [0x23, 0x21] },                      // #!
    // ZIP container. Covers .jar/.apk/.docm and anything else that smuggles
    // code inside an archive. No accepted format here is zip-based.
    { name: "ZIP archive", bytes: [0x50, 0x4B, 0x03, 0x04] },
    { name: "ZIP archive (empty)", bytes: [0x50, 0x4B, 0x05, 0x06] }
];

// Extensions that must never be served back, whatever the bytes say. Checked
// against the ORIGINAL filename before it is discarded.
const FORBIDDEN_EXTENSIONS = [
    ".exe", ".dll", ".so", ".dylib", ".bat", ".cmd", ".com", ".msi",
    ".sh", ".bash", ".zsh", ".ps1", ".psm1",
    ".js", ".mjs", ".cjs", ".jsx", ".ts", ".vbs", ".wsf",
    ".php", ".phtml", ".asp", ".aspx", ".jsp", ".cgi", ".pl", ".py", ".rb",
    ".jar", ".apk", ".app", ".deb", ".rpm",
    ".html", ".htm", ".svg", ".xhtml",
    ".zip", ".rar", ".7z", ".tar", ".gz"
];

// ==========================================
// Limits
// ==========================================

const MB = 1024 * 1024;

const MAX_IMAGE_BYTES = Number(process.env.MAX_IMAGE_BYTES) || 8 * MB;
const MAX_AUDIO_BYTES = Number(process.env.MAX_AUDIO_BYTES) || 16 * MB;

// The hard ceiling multer enforces before anything is buffered. Set to the
// larger of the two so the per-type limit can produce a specific message.
const MAX_UPLOAD_BYTES = Math.max(MAX_IMAGE_BYTES, MAX_AUDIO_BYTES);

// A file smaller than this cannot be a real photo or recording; it is almost
// always a truncated upload or a probe.
const MIN_UPLOAD_BYTES = 64;

const MAX_FILES_PER_REQUEST = 4;

// Bytes read for signature detection. Every magic number here fits well
// inside this.
const SNIFF_BYTES = 32;

// ==========================================
// Media kinds
// ==========================================

const MEDIA_KINDS = {
    IMAGE: "image",
    AUDIO: "audio"
};

const kindForMime = (mime) => {
    if (IMAGE_MIMES.includes(mime)) return MEDIA_KINDS.IMAGE;
    if (AUDIO_MIMES.includes(mime)) return MEDIA_KINDS.AUDIO;
    return null;
};

const maxBytesForMime = (mime) =>
    kindForMime(mime) === MEDIA_KINDS.AUDIO ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;

// ==========================================
// Storage
// ==========================================

// Which adapter services/storage/index.js resolves. "local" needs no
// configuration and is the default so the feature works out of the box.
const STORAGE_DRIVER = (process.env.STORAGE_DRIVER || "local").toLowerCase();

// Where the local adapter writes, and the URL prefix it is served from.
const LOCAL_UPLOAD_DIR = process.env.LOCAL_UPLOAD_DIR || "uploads";
const LOCAL_PUBLIC_PATH = "/uploads";

module.exports = {
    IMAGE_TYPES,
    AUDIO_TYPES,
    ACCEPTED_TYPES,
    ACCEPTED_MIMES,
    ACCEPTED_EXTENSIONS,
    IMAGE_MIMES,
    AUDIO_MIMES,
    MIME_ALIASES,
    EXECUTABLE_MAGIC,
    FORBIDDEN_EXTENSIONS,
    MAX_IMAGE_BYTES,
    MAX_AUDIO_BYTES,
    MAX_UPLOAD_BYTES,
    MIN_UPLOAD_BYTES,
    MAX_FILES_PER_REQUEST,
    SNIFF_BYTES,
    MEDIA_KINDS,
    kindForMime,
    maxBytesForMime,
    STORAGE_DRIVER,
    LOCAL_UPLOAD_DIR,
    LOCAL_PUBLIC_PATH
};
