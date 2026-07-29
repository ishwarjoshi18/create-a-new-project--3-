const mongoose = require("mongoose");

const {
    INCIDENT_CATEGORY_VALUES,
    INCIDENT_STATUS,
    INCIDENT_STATUS_VALUES,
    MODERATION_STATUS,
    MODERATION_STATUS_VALUES,
    VERIFICATION_SCORE,
    VERIFICATION_SCORE_VALUES,
    CONFIRMATION_THRESHOLD,
    DISPUTE_THRESHOLD,
    LIKELY_THRESHOLD,
    COMMUNITY_VERIFIED_THRESHOLD,
    MAX_COMMENT_LENGTH,
    MAX_COMMENTS_PER_INCIDENT,
    DESCRIPTION_MAX
} = require("../constants/incident");

// ==========================================
// Comment (embedded)
// ==========================================
//
// Embedded rather than a separate collection: comments are only ever read with
// their incident, are capped at MAX_COMMENTS_PER_INCIDENT, and a 500-character
// cap keeps the worst case around 100 KB — well inside the document limit and
// far cheaper than a join on every map query.

const commentSchema = new mongoose.Schema(
    {
        author: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // Denormalised so rendering a thread does not populate N users. Empty
        // when the comment is anonymous.
        authorName: {
            type: String,
            default: ""
        },

        anonymous: {
            type: Boolean,
            default: false
        },

        body: {
            type: String,
            required: true,
            trim: true,
            maxlength: MAX_COMMENT_LENGTH
        },

        // Set by a moderator. A hidden comment keeps its row (so the audit
        // trail survives) but is never serialised to a non-admin caller.
        hidden: {
            type: Boolean,
            default: false
        },

        createdAt: {
            type: Date,
            default: Date.now
        }
    },
    { _id: true },
);

// ==========================================
// Incident Report
// ==========================================
//
// A user-submitted safety report, shown on the community map and alongside the
// journey it was reported during.
//
// Anonymity is real, not cosmetic. `reportedBy` is ALWAYS stored — it is what
// makes rate limiting, "my reports" and abuse handling possible — but when
// `anonymous` is true the serializer never emits it, and the public map query
// never projects it. The flag controls disclosure, not collection, and that
// distinction is written down here because getting it wrong the other way
// (dropping the author to honour anonymity) would make the feature
// unmoderatable.

const attachmentSchema = new mongoose.Schema(
    {
        // "image" or "audio". Stored as a URL — see constants/incident.js for
        // why bytes are not inlined.
        kind: {
            type: String,
            enum: ["image", "audio"],
            required: true
        },
        url: {
            type: String,
            required: true,
            trim: true
        }
    },
    { _id: false }
);

const incidentSchema = new mongoose.Schema(
    {
        // Always recorded. Suppressed on read when `anonymous` is true.
        reportedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        // Set when the report was filed during a journey, so it can appear in
        // that journey's summary and timeline. Null for a standalone report
        // filed from the community map.
        journeyId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Journey",
            default: null,
            index: true
        },

        category: {
            type: String,
            enum: INCIDENT_CATEGORY_VALUES,
            required: true,
            index: true
        },

        description: {
            type: String,
            default: "",
            trim: true,
            maxlength: DESCRIPTION_MAX
        },

        // ==========================
        // Location
        // ==========================
        //
        // Stored as GeoJSON [longitude, latitude] — note the order, which is
        // the opposite of every other location field in this codebase. That is
        // the GeoJSON spec, and $near requires it; the serializer converts back
        // to the app's { latitude, longitude } shape so nothing downstream has
        // to remember this.

        location: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point"
            },
            coordinates: {
                type: [Number],
                required: true
            }
        },

        address: {
            type: String,
            default: "",
            trim: true
        },

        attachments: {
            type: [attachmentSchema],
            default: []
        },

        anonymous: {
            type: Boolean,
            default: false
        },

        status: {
            type: String,
            enum: INCIDENT_STATUS_VALUES,
            default: INCIDENT_STATUS.REPORTED,
            index: true
        },

        // Corroboration counters. Users who confirm/dispute are recorded by id
        // so one person cannot vote a report up ten times.
        confirmedBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User"
            }
        ],

        disputedBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User"
            }
        ],

        // ==========================
        // Uploaded media
        // ==========================
        //
        // References to Media documents. The legacy `attachments` array above
        // is retained and still populated by URL-only reports, so nothing that
        // reads it breaks; new uploads land here.
        media: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Media"
            }
        ],

        // ==========================
        // Moderation (Module 3)
        // ==========================
        //
        // Independent of `status` above — see constants/incident.js for why the
        // community signal and the moderator decision are kept apart.

        moderationStatus: {
            type: String,
            enum: MODERATION_STATUS_VALUES,
            default: MODERATION_STATUS.PENDING,
            index: true
        },

        // Hidden by a moderator without being judged. Reversible via Restore,
        // which is why it is a separate flag rather than another status.
        hidden: {
            type: Boolean,
            default: false,
            index: true
        },

        moderatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        moderatedAt: {
            type: Date,
            default: null
        },

        moderationNote: {
            type: String,
            default: ""
        },

        // Set when marked as a duplicate, so the original can be linked to.
        duplicateOf: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Incident",
            default: null
        },

        // ==========================
        // Community verification (Module 4)
        // ==========================

        verificationScore: {
            type: String,
            enum: VERIFICATION_SCORE_VALUES,
            default: VERIFICATION_SCORE.UNVERIFIED,
            index: true
        },

        comments: {
            type: [commentSchema],
            default: []
        },

        // When the incident OCCURRED, which may be earlier than when it was
        // filed — someone reports the dark alley after they are safely home.
        occurredAt: {
            type: Date,
            default: Date.now,
            index: true
        }
    },

    {
        timestamps: true
    }
);

// ==========================================
// Indexes
// ==========================================

// The community map's core query: "incidents near this point". A 2dsphere
// index is required for $near — without it the query errors rather than
// merely running slowly.
incidentSchema.index({ location: "2dsphere" });

// "My reports", newest first.
incidentSchema.index({ reportedBy: 1, createdAt: -1 });

// Map filtering by category within a freshness window.
incidentSchema.index({ category: 1, occurredAt: -1 });

// The moderation queue: one status, newest first. Without this the admin
// dashboard scans the whole collection on every tab change.
incidentSchema.index({ moderationStatus: 1, createdAt: -1 });

// ==========================================
// Status derivation
// ==========================================
//
// Recomputed from the vote arrays on every write, so the stored status can
// never drift from the votes that justify it. A moderator-set "verified" and a
// reporter-set "resolved" are terminal and are never overwritten by votes.

incidentSchema.methods.refreshStatus = function refreshStatus() {

    if (
        this.status === INCIDENT_STATUS.VERIFIED ||
        this.status === INCIDENT_STATUS.RESOLVED
    ) {
        this.refreshVerificationScore();
        return this.status;
    }

    const confirmations = this.confirmedBy?.length || 0;
    const disputes = this.disputedBy?.length || 0;

    if (disputes >= DISPUTE_THRESHOLD && disputes > confirmations) {
        this.status = INCIDENT_STATUS.DISPUTED;
    } else if (confirmations >= CONFIRMATION_THRESHOLD) {
        this.status = INCIDENT_STATUS.CONFIRMED;
    } else {
        this.status = INCIDENT_STATUS.REPORTED;
    }

    this.refreshVerificationScore();

    return this.status;
};

// ==========================================
// Verification score (Module 4)
// ==========================================
//
// The single label a passer-by should read off a marker. It combines both
// signals in a defined order of authority:
//
//   1. A moderator's decision wins outright. A human who looked at the report
//      outranks any number of votes, in both directions.
//   2. Otherwise the community decides, and disputes are weighed against
//      confirmations rather than counted in isolation — otherwise five
//      confirmations and five disputes would read as "verified".
//
// Recomputed on every write, so the stored label can never drift from the
// votes and the moderation state that justify it.

incidentSchema.methods.refreshVerificationScore = function refreshVerificationScore() {

    // ---- 1. Moderator decisions are authoritative ----
    if (this.moderationStatus === MODERATION_STATUS.VERIFIED) {
        this.verificationScore = VERIFICATION_SCORE.VERIFIED;
        return this.verificationScore;
    }

    if (
        this.moderationStatus === MODERATION_STATUS.SPAM ||
        this.moderationStatus === MODERATION_STATUS.REJECTED
    ) {
        this.verificationScore = VERIFICATION_SCORE.SPAM;
        return this.verificationScore;
    }

    // ---- 2. Community signal ----
    const confirmations = this.confirmedBy?.length || 0;
    const disputes = this.disputedBy?.length || 0;

    // Disputes outweighing confirmations is the clearest "do not trust this"
    // the community can produce.
    if (disputes >= DISPUTE_THRESHOLD && disputes > confirmations) {
        this.verificationScore = VERIFICATION_SCORE.SPAM;
    } else if (confirmations >= COMMUNITY_VERIFIED_THRESHOLD && disputes === 0) {
        // Only with NO disputes at all: a strongly corroborated report that
        // somebody still contests is "likely", not "verified".
        this.verificationScore = VERIFICATION_SCORE.VERIFIED;
    } else if (confirmations >= LIKELY_THRESHOLD && confirmations > disputes) {
        this.verificationScore = VERIFICATION_SCORE.LIKELY;
    } else {
        this.verificationScore = VERIFICATION_SCORE.UNVERIFIED;
    }

    return this.verificationScore;
};

// Whether this report belongs on the public map.
incidentSchema.methods.isPubliclyVisible = function isPubliclyVisible() {
    return (
        !this.hidden &&
        this.status !== INCIDENT_STATUS.RESOLVED &&
        ![
            MODERATION_STATUS.REJECTED,
            MODERATION_STATUS.DUPLICATE,
            MODERATION_STATUS.SPAM
        ].includes(this.moderationStatus)
    );
};

// Appends a comment, enforcing the cap. Returns the created subdocument.
incidentSchema.methods.addComment = function addComment({
    author,
    authorName,
    anonymous,
    body
}) {

    if (this.comments.length >= MAX_COMMENTS_PER_INCIDENT) {
        // Oldest-first eviction keeps the thread bounded without failing the
        // write. A capped discussion is better than a rejected one.
        this.comments.shift();
    }

    this.comments.push({
        author,
        authorName: anonymous ? "" : authorName,
        anonymous: !!anonymous,
        body: String(body).slice(0, MAX_COMMENT_LENGTH),
        hidden: false,
        createdAt: new Date()
    });

    return this.comments[this.comments.length - 1];
};

// ==========================================
// Serializer
// ==========================================
//
// `viewerId` decides what the caller is allowed to see about themselves:
// whether they have already voted, and whether this is their own report. It is
// never used to widen what is shown about the AUTHOR.

incidentSchema.statics.toClient = (incident, viewerId = null, options = {}) => {

    if (!incident) return null;

    // `isAdmin` widens what is shown about MODERATION — the note, who acted,
    // hidden comments. It never widens what is shown about an anonymous
    // author, which stays suppressed for everyone.
    const { isAdmin = false } = options;

    const [longitude, latitude] = incident.location?.coordinates || [];

    const viewer = viewerId ? String(viewerId) : null;
    const author = incident.reportedBy ? String(incident.reportedBy) : null;

    const confirmedBy = (incident.confirmedBy || []).map(String);
    const disputedBy = (incident.disputedBy || []).map(String);

    // A populated `media` array yields documents; an unpopulated one yields
    // ids. Both are handled so a caller that skipped .populate() degrades to
    // an empty gallery rather than rendering "[object Object]".
    const media = (incident.media || [])
        .filter((entry) => entry && typeof entry === "object" && entry.url)
        .map((entry) => ({
            _id: String(entry._id),
            url: entry.url,
            kind: entry.kind,
            mime: entry.mime,
            size: entry.size,
            originalName: entry.originalName || "",
            durationSeconds: entry.durationSeconds ?? null,
            scanStatus: entry.scanStatus,
            uploadedAt: entry.uploadedAt
        }));

    const comments = (incident.comments || [])
        // A hidden comment is withheld from everyone except a moderator.
        .filter((comment) => isAdmin || !comment.hidden)
        .map((comment) => ({
            _id: String(comment._id),
            // Anonymity is enforced here, exactly as it is for the report
            // itself: the author id never leaves the server.
            author: comment.anonymous ? null : String(comment.author),
            authorName: comment.anonymous ? "" : (comment.authorName || ""),
            anonymous: !!comment.anonymous,
            body: comment.body,
            hidden: !!comment.hidden,
            isOwn: !!viewer && String(comment.author) === viewer,
            createdAt: comment.createdAt
        }));

    return {
        _id: String(incident._id),
        category: incident.category,
        description: incident.description || "",
        location: {
            latitude,
            longitude,
            address: incident.address || ""
        },
        attachments: (incident.attachments || []).map((a) => ({
            kind: a.kind,
            url: a.url
        })),
        anonymous: !!incident.anonymous,
        status: incident.status,

        // ---- Modules 3 & 4 ----
        moderationStatus: incident.moderationStatus || "pending",
        verificationScore: incident.verificationScore || "unverified",
        hidden: !!incident.hidden,
        media,
        comments,
        commentCount: comments.length,

        // Moderation detail is admin-only: the note and the moderator's
        // identity are internal, and exposing them would let a rejected
        // reporter identify and target whoever rejected them.
        ...(isAdmin
            ? {
                moderationNote: incident.moderationNote || "",
                moderatedBy: incident.moderatedBy ? String(incident.moderatedBy) : null,
                moderatedAt: incident.moderatedAt || null,
                duplicateOf: incident.duplicateOf ? String(incident.duplicateOf) : null
            }
            : {}),

        confirmations: confirmedBy.length,
        disputes: disputedBy.length,
        // Lets the UI show "You confirmed this" and disable the button, rather
        // than accepting a vote the server will reject.
        viewerConfirmed: !!viewer && confirmedBy.includes(viewer),
        viewerDisputed: !!viewer && disputedBy.includes(viewer),
        isOwn: !!viewer && author === viewer,
        // The one place anonymity is enforced on read. An anonymous report
        // never emits its author, not even to the author.
        reportedBy: incident.anonymous ? null : author,
        journeyId: incident.journeyId ? String(incident.journeyId) : null,
        occurredAt: incident.occurredAt,
        createdAt: incident.createdAt
    };
};

module.exports = mongoose.model("Incident", incidentSchema);
