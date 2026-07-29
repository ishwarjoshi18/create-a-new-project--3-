// Incident reporting vocabulary.
//
// Shared by the model, the service, the validators and the community map.
// The frontend mirrors these in lib/incidents.ts.

// ==========================================
// Categories
// ==========================================
//
// Colours live here rather than on the client so a marker, a badge and an
// exported PDF all agree, and so a new category is one edit rather than three.

const INCIDENT_CATEGORIES = {
    HARASSMENT: "harassment",
    SUSPICIOUS_ACTIVITY: "suspicious-activity",
    POOR_LIGHTING: "poor-lighting",
    UNSAFE_AREA: "unsafe-area",
    ROAD_BLOCK: "road-block",
    MEDICAL_EMERGENCY: "medical-emergency",
    ACCIDENT: "accident",
    OTHER: "other"
};

const INCIDENT_CATEGORY_VALUES = Object.values(INCIDENT_CATEGORIES);

const CATEGORY_META = {
    [INCIDENT_CATEGORIES.HARASSMENT]: {
        label: "Harassment",
        icon: "UserX",
        color: "#F43F5E",
        severity: "danger"
    },
    [INCIDENT_CATEGORIES.SUSPICIOUS_ACTIVITY]: {
        label: "Suspicious Activity",
        icon: "EyeOff",
        color: "#FB923C",
        severity: "warning"
    },
    [INCIDENT_CATEGORIES.POOR_LIGHTING]: {
        label: "Poor Lighting",
        icon: "Lightbulb",
        color: "#FBBF24",
        severity: "warning"
    },
    [INCIDENT_CATEGORIES.UNSAFE_AREA]: {
        label: "Unsafe Area",
        icon: "ShieldAlert",
        color: "#EF4444",
        severity: "danger"
    },
    [INCIDENT_CATEGORIES.ROAD_BLOCK]: {
        label: "Blocked Road",
        icon: "Construction",
        color: "#A78BFA",
        severity: "info"
    },
    [INCIDENT_CATEGORIES.MEDICAL_EMERGENCY]: {
        label: "Medical Emergency",
        icon: "HeartPulse",
        color: "#F87171",
        severity: "danger"
    },
    [INCIDENT_CATEGORIES.ACCIDENT]: {
        label: "Accident",
        icon: "CarFront",
        color: "#FB7185",
        severity: "danger"
    },
    [INCIDENT_CATEGORIES.OTHER]: {
        label: "Other",
        icon: "CircleAlert",
        color: "#94A3B8",
        severity: "info"
    }
};

// ==========================================
// Verification
// ==========================================
//
// A single anonymous report is a claim, not a fact, and the map must not
// present it as one. Status is shown on every marker so a user can weigh what
// they are looking at.
//
//   reported  — one report, unreviewed
//   confirmed — corroborated by other users (see CONFIRMATION_THRESHOLD)
//   verified  — reviewed by a moderator. No moderation UI exists yet, so
//               nothing reaches this state today; it is here so the field does
//               not have to be migrated later.
//   disputed  — flagged as inaccurate by others
//   resolved  — the reporter marked it as no longer applicable

const INCIDENT_STATUS = {
    REPORTED: "reported",
    CONFIRMED: "confirmed",
    VERIFIED: "verified",
    DISPUTED: "disputed",
    RESOLVED: "resolved"
};

const INCIDENT_STATUS_VALUES = Object.values(INCIDENT_STATUS);

// Corroborations needed before a report is shown as "confirmed".
const CONFIRMATION_THRESHOLD = 3;

// Disputes needed before it is shown as "disputed".
const DISPUTE_THRESHOLD = 3;

// ==========================================
// Moderation status (admin-driven)
// ==========================================
//
// DELIBERATELY SEPARATE from `status` above, which is community-driven.
//
// Merging them would make the two sources of truth fight: three users
// confirming a report would silently overwrite a moderator's "rejected", and a
// moderator approving one would erase the community signal that justified
// review. They answer different questions — "what do users think?" versus
// "what has a moderator decided?" — and both answers matter.
//
// `status` therefore stays exactly as it was (nothing that reads it changes),
// and this is added alongside it.

const MODERATION_STATUS = {
    PENDING: "pending",
    VERIFIED: "verified",
    REJECTED: "rejected",
    RESOLVED: "resolved",
    DUPLICATE: "duplicate",
    SPAM: "spam"
};

const MODERATION_STATUS_VALUES = Object.values(MODERATION_STATUS);

const MODERATION_STATUS_META = {
    [MODERATION_STATUS.PENDING]: { label: "Pending", tone: "info" },
    [MODERATION_STATUS.VERIFIED]: { label: "Verified", tone: "success" },
    [MODERATION_STATUS.REJECTED]: { label: "Rejected", tone: "danger" },
    [MODERATION_STATUS.RESOLVED]: { label: "Resolved", tone: "success" },
    [MODERATION_STATUS.DUPLICATE]: { label: "Duplicate", tone: "warning" },
    [MODERATION_STATUS.SPAM]: { label: "Spam", tone: "danger" }
};

// Moderation states whose reports must not appear on the public map. A
// rejected, duplicate or spam report is noise at best and misinformation at
// worst; leaving it visible is how a safety map stops being trusted.
const MODERATION_HIDDEN_STATUSES = [
    MODERATION_STATUS.REJECTED,
    MODERATION_STATUS.DUPLICATE,
    MODERATION_STATUS.SPAM
];

// ==========================================
// Moderation actions
// ==========================================
//
// Every one writes a ModerationLog entry. The mapping from action to resulting
// status lives here so the audit log and the state change can never disagree.

const MODERATION_ACTIONS = {
    APPROVE: "approve",
    REJECT: "reject",
    RESOLVE: "resolve",
    MARK_DUPLICATE: "mark-duplicate",
    MARK_SPAM: "mark-spam",
    HIDE: "hide",
    RESTORE: "restore",
    DELETE: "delete"
};

const MODERATION_ACTION_VALUES = Object.values(MODERATION_ACTIONS);

// null means the action changes visibility or deletes, not the status.
const ACTION_RESULT_STATUS = {
    [MODERATION_ACTIONS.APPROVE]: MODERATION_STATUS.VERIFIED,
    [MODERATION_ACTIONS.REJECT]: MODERATION_STATUS.REJECTED,
    [MODERATION_ACTIONS.RESOLVE]: MODERATION_STATUS.RESOLVED,
    [MODERATION_ACTIONS.MARK_DUPLICATE]: MODERATION_STATUS.DUPLICATE,
    [MODERATION_ACTIONS.MARK_SPAM]: MODERATION_STATUS.SPAM,
    [MODERATION_ACTIONS.HIDE]: null,
    [MODERATION_ACTIONS.RESTORE]: null,
    [MODERATION_ACTIONS.DELETE]: null
};

// ==========================================
// Community verification score
// ==========================================
//
// Derived from votes, distinct from both fields above. Answers "how much
// should a passer-by trust this marker?" — the question the map actually needs
// answered, and one neither a raw vote count nor a moderator flag answers on
// its own.

const VERIFICATION_SCORE = {
    VERIFIED: "verified",
    LIKELY: "likely",
    UNVERIFIED: "unverified",
    SPAM: "spam"
};

const VERIFICATION_SCORE_VALUES = Object.values(VERIFICATION_SCORE);

const VERIFICATION_SCORE_META = {
    [VERIFICATION_SCORE.VERIFIED]: {
        label: "Verified",
        tone: "danger",
        hint: "Confirmed by a moderator or strongly corroborated"
    },
    [VERIFICATION_SCORE.LIKELY]: {
        label: "Likely",
        tone: "warning",
        hint: "Corroborated by other users"
    },
    [VERIFICATION_SCORE.UNVERIFIED]: {
        label: "Unverified",
        tone: "info",
        hint: "A single report, not yet corroborated"
    },
    [VERIFICATION_SCORE.SPAM]: {
        label: "Disputed",
        tone: "warning",
        hint: "Others have flagged this as inaccurate"
    }
};

// Confirmations needed for the community alone to reach "likely".
const LIKELY_THRESHOLD = 2;

// Confirmations needed for the community alone to reach "verified" without a
// moderator. Higher than CONFIRMATION_THRESHOLD because this label carries
// more weight than the existing "confirmed" badge.
const COMMUNITY_VERIFIED_THRESHOLD = 5;

// ==========================================
// Comments
// ==========================================

const MAX_COMMENT_LENGTH = 500;
const MAX_COMMENTS_PER_INCIDENT = 200;

// ==========================================
// Map query limits
// ==========================================

// Default radius for "incidents near me", in metres.
const DEFAULT_RADIUS_METERS = 5000;

const MAX_RADIUS_METERS = 50000;

// Ceiling on markers returned in one query. Beyond this the map is unreadable
// and the payload dominates the response.
const MAX_MAP_RESULTS = 300;

// How long a report stays on the community map. Transient hazards (a blocked
// road, poor lighting during works) stop being true, and a map that only ever
// accumulates markers becomes noise nobody trusts.
const MAP_FRESHNESS_DAYS = Number(process.env.INCIDENT_MAP_DAYS) || 90;

// ==========================================
// Attachments
// ==========================================
//
// Media is stored as a URL, not as bytes: this API has a 100 kB JSON body cap
// and MongoDB documents cap at 16 MB, so inlining photos or audio would break
// both. Uploads belong on object storage (S3/Cloudinary), and the client sends
// the resulting URL here.
//
// No upload pipeline exists yet, so in practice these are empty today — the
// field is wired end to end so adding storage later needs no schema change.

const MAX_ATTACHMENT_URL_LENGTH = 500;

const DESCRIPTION_MAX = 1000;

module.exports = {
    INCIDENT_CATEGORIES,
    INCIDENT_CATEGORY_VALUES,
    CATEGORY_META,
    INCIDENT_STATUS,
    INCIDENT_STATUS_VALUES,
    MODERATION_STATUS,
    MODERATION_STATUS_VALUES,
    MODERATION_STATUS_META,
    MODERATION_HIDDEN_STATUSES,
    MODERATION_ACTIONS,
    MODERATION_ACTION_VALUES,
    ACTION_RESULT_STATUS,
    VERIFICATION_SCORE,
    VERIFICATION_SCORE_VALUES,
    VERIFICATION_SCORE_META,
    LIKELY_THRESHOLD,
    COMMUNITY_VERIFIED_THRESHOLD,
    MAX_COMMENT_LENGTH,
    MAX_COMMENTS_PER_INCIDENT,
    CONFIRMATION_THRESHOLD,
    DISPUTE_THRESHOLD,
    DEFAULT_RADIUS_METERS,
    MAX_RADIUS_METERS,
    MAX_MAP_RESULTS,
    MAP_FRESHNESS_DAYS,
    MAX_ATTACHMENT_URL_LENGTH,
    DESCRIPTION_MAX
};
