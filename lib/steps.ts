// Step-based turn-by-turn.
//
// lib/navigation.ts recovers turns from the overview polyline's geometry. That
// was the only option while the backend stored nothing else, and it still is
// the fallback — but geometry cannot tell a signposted junction from a bend,
// and it never knows a road's name. The Directions API returns both, so when
// steps are present they drive navigation and the geometry layer stands down.
//
// Everything here is pure, so it can be verified without a browser or a map.

import { haversine } from "./navigation"
import { decodePolyline, type LatLng } from "./polyline"
import type { RouteStep } from "./types"

// ==========================================
// Maneuvers
// ==========================================
//
// Google's maneuver vocabulary, mapped to the phrases and icons the banner
// uses. An empty maneuver means "keep going", which Google emits for the first
// step of a route and for any continuation.

export type ManeuverKind =
  | "straight"
  | "slight-left"
  | "left"
  | "sharp-left"
  | "slight-right"
  | "right"
  | "sharp-right"
  | "uturn"
  | "roundabout-left"
  | "roundabout-right"
  | "merge"
  | "fork-left"
  | "fork-right"
  | "ramp-left"
  | "ramp-right"
  | "keep-left"
  | "keep-right"
  | "destination"

const MANEUVER_MAP: Record<string, ManeuverKind> = {
  "turn-slight-left": "slight-left",
  "turn-left": "left",
  "turn-sharp-left": "sharp-left",
  "turn-slight-right": "slight-right",
  "turn-right": "right",
  "turn-sharp-right": "sharp-right",
  "uturn-left": "uturn",
  "uturn-right": "uturn",
  "roundabout-left": "roundabout-left",
  "roundabout-right": "roundabout-right",
  merge: "merge",
  "fork-left": "fork-left",
  "fork-right": "fork-right",
  "ramp-left": "ramp-left",
  "ramp-right": "ramp-right",
  "keep-left": "keep-left",
  "keep-right": "keep-right",
  straight: "straight",
}

export function toManeuver(code: string | undefined): ManeuverKind {
  if (!code) return "straight"
  return MANEUVER_MAP[code] ?? "straight"
}

// Which side of the road a maneuver commits you to. This is what makes a
// "get into the left lane" hint possible, and it is the honest limit of it:
// the Directions API returns no lane counts or lane markings at all, so the
// hint is derived from the maneuver itself and is described that way in the UI.
export function maneuverSide(kind: ManeuverKind): "left" | "right" | null {
  if (kind.includes("left")) return "left"
  if (kind.includes("right")) return "right"
  return null
}

// ==========================================
// Position within the step list
// ==========================================

export type StepPosition = {
  index: number
  step: RouteStep
  // The step after this one, which is what a "then …" preview announces.
  next: RouteStep | null
  // Metres to the end of the current step — i.e. to its maneuver.
  distanceToManeuver: number
  // Metres from here to the destination, summed over the remaining steps.
  remainingMeters: number
  // Seconds to the destination using each step's own duration.
  remainingSeconds: number
  maneuver: ManeuverKind
  // Side to favour for the upcoming maneuver, derived from the maneuver.
  laneHint: "left" | "right" | null
}

type Decoded = { step: RouteStep; path: LatLng[]; startOffset: number }

// Decoding every step polyline on each GPS tick would be wasteful, so callers
// build this once per route and reuse it.
export function indexSteps(steps: RouteStep[]): Decoded[] {
  let offset = 0
  return steps.map((step) => {
    const entry = {
      step,
      path: step.polyline ? decodePolyline(step.polyline) : [],
      startOffset: offset,
    }
    offset += step.distanceMeters || 0
    return entry
  })
}

function nearestOnPath(path: LatLng[], position: LatLng) {
  let best = Infinity
  let bestIndex = 0
  for (let i = 0; i < path.length; i++) {
    const d = haversine(path[i], position)
    if (d < best) {
      best = d
      bestIndex = i
    }
  }
  return { distance: best, index: bestIndex }
}

// How far along `path` the vertex at `index` sits.
function travelledTo(path: LatLng[], index: number): number {
  let sum = 0
  for (let i = 1; i <= index && i < path.length; i++) {
    sum += haversine(path[i - 1], path[i])
  }
  return sum
}

/**
 * Locates a live position within a route's steps.
 *
 * Matching is by proximity to each step's own geometry rather than by
 * cumulative distance, so it recovers correctly when the traveller skips ahead,
 * doubles back, or rejoins the route after a detour — all of which break a
 * naive "how far have we gone" counter.
 */
export function locateInSteps(
  indexed: Decoded[],
  position: LatLng | null,
): StepPosition | null {
  if (!indexed.length) return null

  const usable = indexed.filter((entry) => entry.path.length >= 2)

  // No geometry to match against (or no fix yet): report the first step so the
  // banner shows the route's opening instruction instead of nothing.
  if (!position || !usable.length) {
    const first = indexed[0]
    const total = indexed.reduce((sum, e) => sum + (e.step.distanceMeters || 0), 0)
    return {
      index: 0,
      step: first.step,
      next: indexed[1]?.step ?? null,
      distanceToManeuver: first.step.distanceMeters || 0,
      remainingMeters: total,
      remainingSeconds: indexed.reduce(
        (sum, e) => sum + (e.step.durationSeconds || 0),
        0,
      ),
      maneuver: toManeuver(first.step.maneuver),
      laneHint: null,
    }
  }

  let bestEntry = usable[0]
  let bestDistance = Infinity
  let bestVertex = 0

  for (const entry of usable) {
    const { distance, index } = nearestOnPath(entry.path, position)
    if (distance < bestDistance) {
      bestDistance = distance
      bestEntry = entry
      bestVertex = index
    }
  }

  const stepIndex = indexed.indexOf(bestEntry)
  const step = bestEntry.step
  const alongStep = travelledTo(bestEntry.path, bestVertex)
  const stepLength = step.distanceMeters || 0

  const distanceToManeuver = Math.max(0, stepLength - alongStep)

  // Remaining is this step's leftover plus every step after it.
  let remainingMeters = distanceToManeuver
  let remainingSeconds = 0

  // Pro-rate the current step's own duration by how much of it is left.
  if (stepLength > 0) {
    remainingSeconds +=
      (step.durationSeconds || 0) * (distanceToManeuver / stepLength)
  }

  for (let i = stepIndex + 1; i < indexed.length; i++) {
    remainingMeters += indexed[i].step.distanceMeters || 0
    remainingSeconds += indexed[i].step.durationSeconds || 0
  }

  const next = indexed[stepIndex + 1]?.step ?? null

  // The hint describes the maneuver at the END of the current step, which is
  // the one being approached.
  const upcoming = next ? toManeuver(next.maneuver) : "destination"

  return {
    index: stepIndex,
    step,
    next,
    distanceToManeuver,
    remainingMeters,
    remainingSeconds: Math.round(remainingSeconds),
    maneuver: upcoming,
    laneHint: maneuverSide(upcoming),
  }
}

// ==========================================
// Phrasing
// ==========================================

const PHRASE: Record<ManeuverKind, string> = {
  straight: "Continue straight",
  "slight-left": "Bear left",
  left: "Turn left",
  "sharp-left": "Take a sharp left",
  "slight-right": "Bear right",
  right: "Turn right",
  "sharp-right": "Take a sharp right",
  uturn: "Make a U-turn",
  "roundabout-left": "At the roundabout, go left",
  "roundabout-right": "At the roundabout, go right",
  merge: "Merge",
  "fork-left": "Keep left at the fork",
  "fork-right": "Keep right at the fork",
  "ramp-left": "Take the ramp on the left",
  "ramp-right": "Take the ramp on the right",
  "keep-left": "Keep left",
  "keep-right": "Keep right",
  destination: "Arrive at your destination",
}

export function maneuverPhrase(kind: ManeuverKind): string {
  return PHRASE[kind]
}

// Distances are announced in the steps a driver expects, not exact metres.
function announce(meters: number): string {
  if (meters < 30) return "now"
  if (meters < 1000) return `in ${Math.round(meters / 10) * 10} m`
  return `in ${(meters / 1000).toFixed(1)} km`
}

function speakDistance(meters: number): string {
  if (meters < 30) return "now"
  if (meters < 1000) return `in ${Math.round(meters / 50) * 50} meters`
  return `in ${(meters / 1000).toFixed(1)} kilometers`
}

export type StepInstruction = {
  text: string
  speech: string
  kind: ManeuverKind | "arrive"
  distanceMeters: number
  // Google's own wording, which names the road and any landmark.
  detail: string
  // "then turn right" — what happens immediately after the current maneuver.
  then: string | null
  laneHint: "left" | "right" | null
}

// The maneuver after next, so the banner can preview two moves ahead the way a
// map app does when they fall close together.
const THEN_WINDOW_METERS = 400

export function buildStepInstruction(
  position: StepPosition | null,
  indexed: Decoded[],
): StepInstruction | null {
  if (!position) return null

  const { distanceToManeuver, maneuver, next } = position

  if (!next || maneuver === "destination") {
    const arrived = position.remainingMeters <= 40
    return {
      text: arrived ? "You have arrived" : `Destination ${announce(position.remainingMeters)}`,
      speech: arrived
        ? "You have arrived at your destination."
        : "You are approaching your destination.",
      kind: "arrive",
      distanceMeters: position.remainingMeters,
      detail: position.step.instruction,
      then: null,
      laneHint: null,
    }
  }

  const phrase = maneuverPhrase(maneuver)

  // Preview the move after this one only when it lands close behind, which is
  // exactly when a driver needs to know about it in advance.
  const afterNext = indexed[position.index + 2]?.step
  const then =
    afterNext && (next.distanceMeters || 0) <= THEN_WINDOW_METERS
      ? maneuverPhrase(toManeuver(afterNext.maneuver)).toLowerCase()
      : null

  return {
    text: `${phrase} ${announce(distanceToManeuver)}`,
    speech: `${speakDistance(distanceToManeuver)}, ${phrase.toLowerCase()}.${
      then ? ` Then ${then}.` : ""
    }`,
    kind: maneuver,
    distanceMeters: distanceToManeuver,
    detail: next.instruction,
    then,
    laneHint: position.laneHint,
  }
}

// ==========================================
// Staged voice announcements
// ==========================================
//
// A single "turn left in 200 m" repeated on every tick is unusable. Real
// navigation announces a maneuver at fixed distances as you close on it, once
// each. These are the gates; the caller remembers which have fired.

export const ANNOUNCE_GATES = [2000, 1000, 500, 200, 60] as const

export type AnnounceGate = (typeof ANNOUNCE_GATES)[number]

/**
 * Which gates are now "due" for a maneuver at `distanceMeters`.
 * Returns the tightest gate not yet announced, so closing fast never skips
 * straight past every announcement.
 */
export function dueGate(
  distanceMeters: number,
  fired: Set<number>,
): AnnounceGate | null {
  // Tightest first: at 40 m the "now" announcement matters more than the
  // 200 m one that was missed while the GPS was catching up.
  for (let i = ANNOUNCE_GATES.length - 1; i >= 0; i--) {
    const gate = ANNOUNCE_GATES[i]
    if (distanceMeters <= gate && !fired.has(gate)) return gate
  }
  return null
}

// ==========================================
// Traffic
// ==========================================

export type TrafficLevel = "clear" | "light" | "moderate" | "heavy"

export type TrafficReading = {
  level: TrafficLevel
  delaySeconds: number
  label: string
  // False when Directions returned no traffic model, so the UI can say
  // "unavailable" instead of implying the road is clear.
  reported: boolean
}

// Graded on proportional delay rather than absolute minutes: five minutes lost
// on a ten-minute trip is a different situation from five minutes on an hour.
export function readTraffic(
  freeFlowSeconds: number | null | undefined,
  trafficSeconds: number | null | undefined,
): TrafficReading {
  if (!freeFlowSeconds || !trafficSeconds) {
    return {
      level: "clear",
      delaySeconds: 0,
      label: "Traffic unavailable",
      reported: false,
    }
  }

  const delay = Math.max(0, trafficSeconds - freeFlowSeconds)
  const ratio = delay / freeFlowSeconds
  const minutes = Math.round(delay / 60)

  if (ratio < 0.05) {
    return { level: "clear", delaySeconds: delay, label: "Clear roads", reported: true }
  }
  if (ratio < 0.2) {
    return {
      level: "light",
      delaySeconds: delay,
      label: minutes >= 1 ? `Light traffic · +${minutes} min` : "Light traffic",
      reported: true,
    }
  }
  if (ratio < 0.45) {
    return {
      level: "moderate",
      delaySeconds: delay,
      label: `Moderate traffic · +${minutes} min`,
      reported: true,
    }
  }
  return {
    level: "heavy",
    delaySeconds: delay,
    label: `Heavy traffic · +${minutes} min`,
    reported: true,
  }
}

// ==========================================
// Arrival clock
// ==========================================

export function arrivalClock(etaSeconds: number | null, from = Date.now()): string {
  if (etaSeconds == null) return "—"
  return new Date(from + etaSeconds * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })
}
