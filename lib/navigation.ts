// Turn-by-turn navigation derived from route geometry.
//
// The backend stores Google's overview polyline but not the per-step
// maneuvers, so turns are recovered from the geometry itself: walk the decoded
// path, compare the heading before and after each vertex, and classify the
// change. Road names come from reverse-geocoding a turn point on approach.
//
// Everything here is pure, so it can be verified without a browser or a map.

import { decodePolyline, type LatLng } from "./polyline"

const EARTH_RADIUS_M = 6371000

// ==========================================
// Geometry
// ==========================================

const toRad = (deg: number) => (deg * Math.PI) / 180
const toDeg = (rad: number) => (rad * 180) / Math.PI

export function haversine(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Compass bearing from a to b, 0-360 clockwise from north.
export function bearing(a: LatLng, b: LatLng): number {
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const dLng = toRad(b.lng - a.lng)

  const y = Math.sin(dLng) * Math.cos(lat2)
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)

  return (toDeg(Math.atan2(y, x)) + 360) % 360
}

// Signed smallest angle between two bearings: negative left, positive right.
export function bearingDelta(from: number, to: number): number {
  let delta = ((to - from + 540) % 360) - 180
  // -180 and 180 are the same turn; report it consistently.
  if (delta === -180) delta = 180
  return delta
}

// ==========================================
// Position along a route
// ==========================================

export type RouteMatch = {
  // Index of the path vertex the position is closest to.
  index: number
  // Perpendicular-ish distance from the route, in metres.
  offRouteMeters: number
  // How far along the route that point is, in metres.
  traveledMeters: number
  remainingMeters: number
}

// Cumulative distance to each vertex.
export function cumulativeDistances(path: LatLng[]): number[] {
  const out: number[] = new Array(path.length)
  out[0] = 0
  for (let i = 1; i < path.length; i++) {
    out[i] = out[i - 1] + haversine(path[i - 1], path[i])
  }
  return out
}

export function routeLength(path: LatLng[]): number {
  if (path.length < 2) return 0
  const cum = cumulativeDistances(path)
  return cum[cum.length - 1]
}

// Snaps a live position onto the route. Vertex-based rather than true
// perpendicular projection: overview polylines are dense enough that the
// difference is well inside GPS error, and it keeps this cheap enough to run
// on every location tick.
export function matchToRoute(path: LatLng[], position: LatLng): RouteMatch | null {
  if (path.length < 2) return null

  const cum = cumulativeDistances(path)
  let bestIndex = 0
  let bestDistance = Infinity

  for (let i = 0; i < path.length; i++) {
    const d = haversine(path[i], position)
    if (d < bestDistance) {
      bestDistance = d
      bestIndex = i
    }
  }

  const total = cum[cum.length - 1]
  return {
    index: bestIndex,
    offRouteMeters: bestDistance,
    traveledMeters: cum[bestIndex],
    remainingMeters: Math.max(0, total - cum[bestIndex]),
  }
}

// ==========================================
// Turns
// ==========================================

export type TurnKind =
  | "straight"
  | "slight-left"
  | "left"
  | "sharp-left"
  | "slight-right"
  | "right"
  | "sharp-right"
  | "uturn"

export type Turn = {
  index: number
  point: LatLng
  // Signed heading change at this vertex.
  delta: number
  kind: TurnKind
  // Distance from the route start to this turn.
  atMeters: number
}

export function classifyTurn(delta: number): TurnKind {
  const magnitude = Math.abs(delta)
  if (magnitude >= 150) return "uturn"
  if (magnitude < 20) return "straight"

  const side = delta < 0 ? "left" : "right"
  if (magnitude < 45) return `slight-${side}` as TurnKind
  if (magnitude < 110) return side as TurnKind
  return `sharp-${side}` as TurnKind
}

// Heading of the route around a vertex, measured over a window so that a
// cluster of nearby points does not produce a noisy bearing.
function windowedBearing(
  path: LatLng[],
  cum: number[],
  index: number,
  windowMeters: number,
  direction: "before" | "after",
): number | null {
  const anchor = path[index]
  if (direction === "before") {
    for (let i = index - 1; i >= 0; i--) {
      if (cum[index] - cum[i] >= windowMeters) return bearing(path[i], anchor)
    }
    return index > 0 ? bearing(path[0], anchor) : null
  }
  for (let i = index + 1; i < path.length; i++) {
    if (cum[i] - cum[index] >= windowMeters) return bearing(anchor, path[i])
  }
  return index < path.length - 1
    ? bearing(anchor, path[path.length - 1])
    : null
}

export function detectTurns(
  path: LatLng[],
  { windowMeters = 25, mergeWithinMeters = 30, minDelta = 20 } = {},
): Turn[] {
  if (path.length < 3) return []

  const cum = cumulativeDistances(path)
  const found: Turn[] = []

  for (let i = 1; i < path.length - 1; i++) {
    const before = windowedBearing(path, cum, i, windowMeters, "before")
    const after = windowedBearing(path, cum, i, windowMeters, "after")
    if (before == null || after == null) continue

    const delta = bearingDelta(before, after)
    if (Math.abs(delta) < minDelta) continue

    found.push({
      index: i,
      point: path[i],
      delta,
      kind: classifyTurn(delta),
      atMeters: cum[i],
    })
  }

  // A single real-world corner often spans several vertices; keep the sharpest.
  const merged: Turn[] = []
  for (const turn of found) {
    const previous = merged[merged.length - 1]
    if (previous && turn.atMeters - previous.atMeters <= mergeWithinMeters) {
      if (Math.abs(turn.delta) > Math.abs(previous.delta)) {
        merged[merged.length - 1] = turn
      }
      continue
    }
    merged.push(turn)
  }

  return merged
}

export function nextTurn(turns: Turn[], traveledMeters: number): Turn | null {
  for (const turn of turns) {
    // Small tolerance so a turn is not considered passed while standing on it.
    if (turn.atMeters > traveledMeters + 5) return turn
  }
  return null
}

// ==========================================
// Instructions
// ==========================================

const TURN_PHRASE: Record<TurnKind, string> = {
  straight: "Continue straight",
  "slight-left": "Bear left",
  left: "Turn left",
  "sharp-left": "Take a sharp left",
  "slight-right": "Bear right",
  right: "Turn right",
  "sharp-right": "Take a sharp right",
  uturn: "Make a U-turn",
}

export type Instruction = {
  // Short banner text, e.g. "Turn left in 200 m".
  text: string
  // Spoken form, which reads distances aloud more naturally.
  speech: string
  kind: TurnKind | "destination" | "arrive"
  distanceMeters: number | null
  road?: string
}

// Distances are announced in steps a driver expects rather than exact metres.
function announceDistance(meters: number): string {
  if (meters < 30) return "now"
  if (meters < 1000) return `in ${Math.round(meters / 10) * 10} m`
  return `in ${(meters / 1000).toFixed(1)} km`
}

function speakDistance(meters: number): string {
  if (meters < 30) return "now"
  if (meters < 1000) return `in ${Math.round(meters / 50) * 50} meters`
  return `in ${(meters / 1000).toFixed(1)} kilometers`
}

export function buildInstruction({
  turn,
  distanceToTurn,
  remainingMeters,
  road,
}: {
  turn: Turn | null
  distanceToTurn: number | null
  remainingMeters: number
  road?: string
}): Instruction {
  // Arrival takes priority over any remaining geometry.
  if (remainingMeters <= 40) {
    return {
      text: "You have arrived",
      speech: "You have arrived at your destination.",
      kind: "arrive",
      distanceMeters: 0,
    }
  }

  if (remainingMeters <= 250 && (!turn || (distanceToTurn ?? 0) > remainingMeters)) {
    return {
      text: `Destination ahead · ${Math.round(remainingMeters)} m`,
      speech: "You are approaching your destination.",
      kind: "destination",
      distanceMeters: remainingMeters,
    }
  }

  if (!turn || distanceToTurn == null) {
    return {
      text: "Continue straight",
      speech: "Continue straight.",
      kind: "straight",
      distanceMeters: null,
      road,
    }
  }

  const phrase = TURN_PHRASE[turn.kind]
  const onto = road ? ` onto ${road}` : ""

  return {
    text: `${phrase} ${announceDistance(distanceToTurn)}${onto}`,
    speech: `${speakDistance(distanceToTurn)}, ${phrase.toLowerCase()}${onto}.`,
    kind: turn.kind,
    distanceMeters: distanceToTurn,
    road,
  }
}

// ==========================================
// Deviation
// ==========================================

// GPS in a city drifts by tens of metres, so the threshold is generous enough
// that normal error never raises a false "off route".
export const OFF_ROUTE_METERS = 70

export function isOffRoute(match: RouteMatch | null): boolean {
  return !!match && match.offRouteMeters > OFF_ROUTE_METERS
}

// ==========================================
// ETA
// ==========================================

// Uses live speed when it is trustworthy, otherwise falls back to the pace
// implied by the route's own duration estimate.
export function estimateEta({
  remainingMeters,
  speedMps,
  routeDurationSeconds,
  routeDistanceMeters,
}: {
  remainingMeters: number
  speedMps?: number | null
  routeDurationSeconds?: number | null
  routeDistanceMeters?: number | null
}): number | null {
  if (remainingMeters <= 0) return 0

  // Below walking pace the reading is usually noise from a stationary device.
  if (speedMps != null && speedMps > 0.8) {
    return Math.round(remainingMeters / speedMps)
  }

  if (routeDurationSeconds && routeDistanceMeters && routeDistanceMeters > 0) {
    const pace = routeDurationSeconds / routeDistanceMeters
    return Math.round(remainingMeters * pace)
  }

  return null
}

export function formatEtaClock(seconds: number, from = Date.now()): string {
  return new Date(from + seconds * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })
}

// km/h from m/s, for display.
export function toKmh(speedMps: number | null | undefined): number | null {
  if (speedMps == null || Number.isNaN(speedMps) || speedMps < 0) return null
  return Math.round(speedMps * 3.6)
}

// ==========================================
// Speed advisory
// ==========================================
//
// SHEild receives no posted speed limits. Google Directions does not return
// them, the Roads API's speedLimits endpoint is Enterprise-only, and no other
// source is integrated. So this deliberately does NOT claim "you are over the
// limit" — it compares the live reading against what the chosen travel mode
// normally sustains, which is a statement SHEild can actually stand behind.
//
// It earns its place on a safety app rather than a speedometer: a phone
// declaring 90 km/h on a journey the traveller started as "Walk" almost always
// means she is in a stranger's vehicle, and that is worth surfacing. The
// opposite reading — a Cab crawling at 3 km/h — is the other half of the same
// signal.

export type TravelModeName =
  | "Walk"
  | "Bike"
  | "Car"
  | "Cab"
  | "Auto"
  | "Bus"
  | "Metro"

// Typical sustained speed in km/h for each mode. `advisory` is the point past
// which the reading stops matching the mode; `cruise` is the ordinary upper end
// of normal travel, used only to draw the gauge, never to warn.
const MODE_ENVELOPE: Record<TravelModeName, { cruise: number; advisory: number }> = {
  Walk: { cruise: 6, advisory: 12 },
  Bike: { cruise: 25, advisory: 45 },
  Car: { cruise: 60, advisory: 85 },
  Cab: { cruise: 60, advisory: 85 },
  Auto: { cruise: 40, advisory: 60 },
  Bus: { cruise: 45, advisory: 70 },
  Metro: { cruise: 60, advisory: 90 },
}

// Used when the journey records no travel mode. The widest envelope of the set,
// so an unknown mode never produces a warning a known one would not.
const DEFAULT_ENVELOPE = { cruise: 60, advisory: 90 }

export function speedEnvelope(mode: string | null | undefined) {
  if (!mode) return DEFAULT_ENVELOPE
  return MODE_ENVELOPE[mode as TravelModeName] ?? DEFAULT_ENVELOPE
}

export type SpeedAdvisory = {
  // "unknown" when the device reports no speed at all — a desktop browser, or
  // a phone that has not yet produced two fixes. Never silently "normal".
  level: "unknown" | "stopped" | "normal" | "brisk" | "over"
  speedKmh: number | null
  // Where the reading sits inside the mode's envelope, 0-1, for the gauge.
  fraction: number
  label: string
  // Populated only at "over". This is the text shown as a warning, and it says
  // what it is measuring rather than implying a posted limit.
  warning: string | null
}

// Below this a GPS reading is drift from a stationary device, not travel.
const STATIONARY_KMH = 2

export function readSpeed(
  speedKmh: number | null,
  travelMode: string | null | undefined,
): SpeedAdvisory {
  const { cruise, advisory } = speedEnvelope(travelMode)
  const mode = travelMode || "this journey"

  if (speedKmh == null || Number.isNaN(speedKmh)) {
    return {
      level: "unknown",
      speedKmh: null,
      fraction: 0,
      label: "Speed unavailable",
      warning: null,
    }
  }

  const fraction = Math.max(0, Math.min(1, speedKmh / advisory))

  if (speedKmh < STATIONARY_KMH) {
    return {
      level: "stopped",
      speedKmh,
      fraction,
      label: "Stopped",
      warning: null,
    }
  }

  if (speedKmh > advisory) {
    return {
      level: "over",
      speedKmh,
      fraction: 1,
      label: `${Math.round(speedKmh)} km/h`,
      warning:
        travelMode === "Walk" || travelMode === "Bike"
          ? `${Math.round(speedKmh)} km/h is far above ${mode} pace — are you in a vehicle?`
          : `${Math.round(speedKmh)} km/h is above the usual pace for ${mode}. SHEild has no posted speed limit for this road.`,
    }
  }

  return {
    level: speedKmh > cruise ? "brisk" : "normal",
    speedKmh,
    fraction,
    label: `${Math.round(speedKmh)} km/h`,
    warning: null,
  }
}

// ==========================================
// Route state
// ==========================================

export type NavState = {
  path: LatLng[]
  match: RouteMatch | null
  turns: Turn[]
  upcoming: Turn | null
  distanceToTurn: number | null
  offRoute: boolean
  remainingMeters: number
  progress: number
}

export function computeNavState(
  encodedPolyline: string,
  position: LatLng | null,
  fallbackRemaining?: number | null,
): NavState {
  const path = decodePolyline(encodedPolyline)

  if (path.length < 2) {
    return {
      path,
      match: null,
      turns: [],
      upcoming: null,
      distanceToTurn: null,
      offRoute: false,
      remainingMeters: fallbackRemaining ?? 0,
      progress: 0,
    }
  }

  const turns = detectTurns(path)
  const match = position ? matchToRoute(path, position) : null
  const total = routeLength(path)

  const remainingMeters = match
    ? match.remainingMeters
    : (fallbackRemaining ?? total)

  const upcoming = match ? nextTurn(turns, match.traveledMeters) : (turns[0] ?? null)
  const distanceToTurn =
    upcoming && match ? Math.max(0, upcoming.atMeters - match.traveledMeters) : null

  return {
    path,
    match,
    turns,
    upcoming,
    distanceToTurn,
    offRoute: isOffRoute(match),
    remainingMeters,
    progress:
      total > 0
        ? Math.max(0, Math.min(100, Math.round((1 - remainingMeters / total) * 100)))
        : 0,
  }
}
