// Incident presentation.
//
// Mirrors Server/constants/incident.js. The backend also serves this metadata
// from /api/incidents/categories, and that endpoint stays the source of truth
// for anything rendered from live data — this table exists so the report form
// and the map legend can render instantly without waiting on a round-trip, and
// so the values are typed at build time.

import type {
  IncidentCategory,
  IncidentStatus,
  TimelineSeverity,
  VerificationScore,
} from "./types"

export type IncidentCategoryInfo = {
  value: IncidentCategory
  label: string
  color: string
  severity: TimelineSeverity
  // What the user is telling us, in their words. Shown under each option on
  // the report form so people pick the right category.
  hint: string
}

export const INCIDENT_CATEGORY_LIST: IncidentCategoryInfo[] = [
  {
    value: "harassment",
    label: "Harassment",
    color: "#F43F5E",
    severity: "danger",
    hint: "Following, catcalling, unwanted contact",
  },
  {
    value: "suspicious-activity",
    label: "Suspicious Activity",
    color: "#FB923C",
    severity: "warning",
    hint: "Someone or something that felt wrong",
  },
  {
    value: "poor-lighting",
    label: "Poor Lighting",
    color: "#FBBF24",
    severity: "warning",
    hint: "Broken or missing street lights",
  },
  {
    value: "unsafe-area",
    label: "Unsafe Area",
    color: "#EF4444",
    severity: "danger",
    hint: "An area you'd warn someone else about",
  },
  {
    value: "road-block",
    label: "Blocked Road",
    color: "#A78BFA",
    severity: "info",
    hint: "Construction, closure or obstruction",
  },
  {
    value: "medical-emergency",
    label: "Medical Emergency",
    color: "#F87171",
    severity: "danger",
    hint: "Someone needing medical help",
  },
  {
    value: "accident",
    label: "Accident",
    color: "#FB7185",
    severity: "danger",
    hint: "A collision or injury",
  },
  {
    value: "other",
    label: "Other",
    color: "#94A3B8",
    severity: "info",
    hint: "Anything else worth flagging",
  },
]

const BY_VALUE = new Map(INCIDENT_CATEGORY_LIST.map((c) => [c.value, c]))

export function incidentCategory(value: IncidentCategory): IncidentCategoryInfo {
  return BY_VALUE.get(value) ?? INCIDENT_CATEGORY_LIST[INCIDENT_CATEGORY_LIST.length - 1]
}

// ==========================================
// Verification status
// ==========================================
//
// Every marker states how much it should be trusted. A single unreviewed
// report is a claim, not a fact, and presenting the two identically is how a
// community map stops being believed.

export const INCIDENT_STATUS_INFO: Record<
  IncidentStatus,
  { label: string; tone: TimelineSeverity; hint: string }
> = {
  reported: {
    label: "Reported",
    tone: "info",
    hint: "One report, not yet corroborated",
  },
  confirmed: {
    label: "Confirmed",
    tone: "warning",
    hint: "Corroborated by several people",
  },
  verified: {
    label: "Verified",
    tone: "danger",
    hint: "Reviewed and verified",
  },
  disputed: {
    label: "Disputed",
    tone: "warning",
    hint: "Others say this isn't accurate",
  },
  resolved: {
    label: "Resolved",
    tone: "success",
    hint: "No longer applicable",
  },
}

// ==========================================
// Verification score (Module 4)
// ==========================================
//
// The single label a passer-by should read off a marker. Mirrors
// VERIFICATION_SCORE_META in Server/constants/incident.js, where the derivation
// (moderator decision outranks community vote) is documented.

export const VERIFICATION_INFO: Record<
  VerificationScore,
  { label: string; tone: TimelineSeverity; hint: string }
> = {
  verified: {
    label: "Verified",
    tone: "danger",
    hint: "Confirmed by a moderator or strongly corroborated",
  },
  likely: {
    label: "Likely",
    tone: "warning",
    hint: "Corroborated by other users",
  },
  unverified: {
    label: "Unverified",
    tone: "info",
    hint: "A single report, not yet corroborated",
  },
  spam: {
    label: "Disputed",
    tone: "warning",
    hint: "Others have flagged this as inaccurate",
  },
}

// ==========================================
// Formatting
// ==========================================

export function incidentAge(occurredAt: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(occurredAt).getTime()) / 1000))

  if (seconds < 3600) {
    const minutes = Math.max(1, Math.round(seconds / 60))
    return `${minutes} min ago`
  }

  const hours = Math.round(seconds / 3600)
  if (hours < 24) return `${hours}h ago`

  const days = Math.round(hours / 24)
  if (days < 30) return `${days}d ago`

  return new Date(occurredAt).toLocaleDateString([], { day: "numeric", month: "short" })
}
