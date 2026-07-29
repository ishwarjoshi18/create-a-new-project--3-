// Per-route safety intelligence.
//
// Everything here is derived from data the backend already returns. Nothing is
// invented, and where a field genuinely does not exist it is reported as
// unavailable rather than filled in with a plausible number.
//
// What the API actually gives us, per route:
//   distance / duration            real, from Directions
//   duration_in_traffic            real, from Directions (driving, when returned)
//   polyline + steps               real, from Directions
//   summary ("via NH 48")          real, from Directions
//   safetyScore / riskLevel        ALWAYS 0 / "Unknown" — mapServices sets
//                                  these as placeholders and never fills them
//
// And per JOURNEY (not per route): nearbyPolice, nearbyHospitals,
// nearbyPetrolPumps, nearbyMetroStations — each with real coordinates.
//
// So the one honest way to score routes against each other is to measure which
// of those real, located places actually lie along each route's own geometry.
// That is what this module does.
//
// Deliberately pure, so it can be reasoned about without a browser or a map.

import { haversine } from "./navigation"
import { decodePolyline, type LatLng } from "./polyline"
import { readTraffic, type TrafficReading } from "./steps"
import type { Journey, NearbyPlace, RouteOption } from "./types"

// ==========================================
// Coverage
// ==========================================

// A place this far from the route is close enough to reach from it. Wide
// enough to survive the overview polyline's simplification, tight enough that
// "near the route" still means something.
export const CORRIDOR_METERS = 800

// Sampling stride over the decoded path. An overview polyline for a city
// journey runs to hundreds of vertices; testing every one against every place
// is O(n·m) on each render for no extra accuracy at an 800 m radius.
const SAMPLE_STRIDE_METERS = 250

/** Thins a path to roughly one point per `strideMeters`, keeping both ends. */
function samplePath(path: LatLng[], strideMeters = SAMPLE_STRIDE_METERS): LatLng[] {
  if (path.length <= 2) return path

  const out: LatLng[] = [path[0]]
  let carried = 0

  for (let i = 1; i < path.length; i++) {
    carried += haversine(path[i - 1], path[i])
    if (carried >= strideMeters) {
      out.push(path[i])
      carried = 0
    }
  }

  const last = path[path.length - 1]
  if (out[out.length - 1] !== last) out.push(last)
  return out
}

/** The places from `places` that lie within `radius` of the sampled path. */
export function placesAlong(
  places: NearbyPlace[] | undefined,
  sampled: LatLng[],
  radius = CORRIDOR_METERS,
): NearbyPlace[] {
  if (!places?.length || !sampled.length) return []

  return places.filter((place) => {
    if (place.latitude == null || place.longitude == null) return false
    const point = { lat: place.latitude, lng: place.longitude }
    return sampled.some((vertex) => haversine(vertex, point) <= radius)
  })
}

// ==========================================
// Scoring
// ==========================================
//
// Same weights and the same risk thresholds the backend uses in
// journeyController.calculateSafetyScore, so a route's rating can never
// contradict the journey-level rating shown elsewhere in the app.
//
// The backend also weights bus stops (15). The Journey document has no
// nearbyBusStops field, so the browser cannot see them — the remaining weights
// are renormalised over what is actually available rather than silently
// capping every route at 85.

const WEIGHTS = {
  police: { weight: 35, saturation: 3 },
  hospitals: { weight: 25, saturation: 3 },
  metro: { weight: 15, saturation: 2 },
  petrol: { weight: 10, saturation: 2 },
} as const

const WEIGHT_TOTAL = Object.values(WEIGHTS).reduce((sum, w) => sum + w.weight, 0)

export type CoverageCounts = {
  police: number
  hospitals: number
  metro: number
  petrol: number
}

export function coverageScore(counts: CoverageCounts): number {
  const raw = (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce(
    (score, key) => {
      const { weight, saturation } = WEIGHTS[key]
      return score + Math.min(counts[key] / saturation, 1) * weight
    },
    0,
  )
  return Math.round((raw / WEIGHT_TOTAL) * 100)
}

// Identical thresholds to the backend's calculateRiskLevel.
export function riskFromScore(score: number): "Low" | "Medium" | "High" {
  if (score >= 80) return "Low"
  if (score >= 50) return "Medium"
  return "High"
}

// ==========================================
// Classification
// ==========================================

export type RouteKind = "recommended" | "fastest" | "balanced" | "alternative"

export const ROUTE_KIND_LABEL: Record<RouteKind, string> = {
  recommended: "AI Recommended",
  fastest: "Fastest",
  balanced: "Balanced",
  alternative: "Alternative",
}

// Purple / green / orange / gray, matching the map polylines exactly so a card
// and its line are unmistakably the same route.
export const ROUTE_KIND_COLOR: Record<RouteKind, string> = {
  recommended: "#A855F7",
  fastest: "#34D399",
  balanced: "#FB923C",
  alternative: "#94A3B8",
}

export const ROUTE_KIND_CLASS: Record<
  RouteKind,
  { text: string; bg: string; ring: string; border: string }
> = {
  recommended: {
    text: "text-[#C084FC]",
    bg: "bg-[#A855F7]/12",
    ring: "ring-[#A855F7]/45",
    border: "border-[#A855F7]/55",
  },
  fastest: {
    text: "text-emerald-300",
    bg: "bg-emerald-500/12",
    ring: "ring-emerald-500/45",
    border: "border-emerald-500/55",
  },
  balanced: {
    text: "text-orange-300",
    bg: "bg-orange-500/12",
    ring: "ring-orange-500/45",
    border: "border-orange-500/55",
  },
  alternative: {
    text: "text-slate-300",
    bg: "bg-slate-400/12",
    ring: "ring-slate-400/40",
    border: "border-slate-400/45",
  },
}

// ==========================================
// A scored route
// ==========================================

export type ScoredRoute = {
  index: number
  route: RouteOption
  kind: RouteKind
  color: string

  // Google's own label for the route, e.g. "via Sri Aurobindo Marg".
  name: string

  distanceMeters: number
  distanceText: string

  // Traffic-aware where Directions returned it, free-flow otherwise.
  etaSeconds: number
  etaText: string
  traffic: TrafficReading

  // Emergency services actually located along THIS route's geometry.
  police: NearbyPlace[]
  hospitals: NearbyPlace[]
  metro: NearbyPlace[]
  petrol: NearbyPlace[]

  safetyScore: number
  riskLevel: "Low" | "Medium" | "High"

  // Real, comparative statements about this route. Never speculative.
  pros: string[]
  cons: string[]
}

function formatDuration(seconds: number): string {
  if (!seconds) return "—"
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function formatDistance(meters: number): string {
  if (!meters) return "—"
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`
}

/**
 * Scores every route on a journey against every other.
 *
 * `recommendedIndex` is the backend's own choice (journey.recommendedRoute),
 * so the purple "AI Recommended" line is the server's decision, not a second
 * opinion invented here.
 */
export function scoreRoutes(journey: Journey | null): ScoredRoute[] {
  const routes = journey?.alternativeRoutes ?? []
  if (!routes.length) return []

  const recommendedIndex = journey?.recommendedRoute ?? 0

  // ---- Pass 1: measure each route independently ---------------------------
  const measured = routes.map((route, index) => {
    const path = decodePolyline(route.polyline || "")
    const sampled = samplePath(path)

    const police = placesAlong(journey?.nearbyPolice, sampled)
    const hospitals = placesAlong(journey?.nearbyHospitals, sampled)
    const metro = placesAlong(journey?.nearbyMetroStations, sampled)
    const petrol = placesAlong(journey?.nearbyPetrolPumps, sampled)

    const counts: CoverageCounts = {
      police: police.length,
      hospitals: hospitals.length,
      metro: metro.length,
      petrol: petrol.length,
    }

    const safetyScore = coverageScore(counts)

    // Traffic-aware when Directions returned it; free-flow otherwise.
    const etaSeconds = route.trafficDurationValue || route.durationValue || 0

    return {
      index,
      route,
      name: route.summary?.trim() || `Route ${index + 1}`,
      distanceMeters: route.distanceValue || 0,
      distanceText: route.distance || formatDistance(route.distanceValue || 0),
      etaSeconds,
      etaText: route.trafficDuration || route.duration || formatDuration(etaSeconds),
      traffic: readTraffic(route.durationValue, route.trafficDurationValue),
      police,
      hospitals,
      metro,
      petrol,
      safetyScore,
      riskLevel: riskFromScore(safetyScore),
    }
  })

  // ---- Pass 2: comparisons across the set ---------------------------------
  const fastestEta = Math.min(...measured.map((r) => r.etaSeconds || Infinity))
  const slowestEta = Math.max(...measured.map((r) => r.etaSeconds))
  const shortest = Math.min(...measured.map((r) => r.distanceMeters || Infinity))
  const bestSafety = Math.max(...measured.map((r) => r.safetyScore))
  const mostPolice = Math.max(...measured.map((r) => r.police.length))
  const mostHospitals = Math.max(...measured.map((r) => r.hospitals.length))
  const leastDelay = Math.min(...measured.map((r) => r.traffic.delaySeconds))

  const fastestIndex = measured.findIndex((r) => r.etaSeconds === fastestEta)

  // "Balanced" is the best combined standing on safety and time among the
  // routes that are neither the recommendation nor the outright fastest.
  const balancedIndex = (() => {
    const candidates = measured.filter(
      (r) => r.index !== recommendedIndex && r.index !== fastestIndex,
    )
    if (!candidates.length) return -1

    const span = slowestEta - fastestEta || 1
    let best = candidates[0]
    let bestValue = -Infinity

    for (const candidate of candidates) {
      // Safety normalised 0-1, time penalty normalised 0-1, equally weighted.
      const safety = candidate.safetyScore / 100
      const speed = 1 - (candidate.etaSeconds - fastestEta) / span
      const value = safety + speed
      if (value > bestValue) {
        bestValue = value
        best = candidate
      }
    }
    return best.index
  })()

  return measured.map((r) => {
    const kind: RouteKind =
      r.index === recommendedIndex
        ? "recommended"
        : r.index === fastestIndex
          ? "fastest"
          : r.index === balancedIndex
            ? "balanced"
            : "alternative"

    const pros: string[] = []
    const cons: string[] = []

    // ---- Why this route? Every line is a fact about real data -------------

    if (r.index === recommendedIndex) {
      pros.push("SHEild's recommended route for this journey")
    }

    if (r.etaSeconds === fastestEta && measured.length > 1) {
      const saved = Math.round((slowestEta - fastestEta) / 60)
      pros.push(
        saved >= 1
          ? `Fastest option — about ${saved} min quicker than the slowest`
          : "Fastest option",
      )
    } else if (r.etaSeconds > fastestEta) {
      const lost = Math.round((r.etaSeconds - fastestEta) / 60)
      if (lost >= 1) cons.push(`About ${lost} min slower than the fastest route`)
    }

    if (r.distanceMeters === shortest && measured.length > 1) {
      pros.push(`Shortest route at ${r.distanceText}`)
    }

    if (r.police.length > 0) {
      pros.push(
        `${r.police.length} police station${r.police.length === 1 ? "" : "s"} within ${CORRIDOR_METERS} m of this route`,
      )
    } else {
      cons.push(`No police station recorded within ${CORRIDOR_METERS} m of this route`)
    }

    if (r.hospitals.length > 0) {
      pros.push(
        `${r.hospitals.length} hospital${r.hospitals.length === 1 ? "" : "s"} reachable along the way`,
      )
    }

    if (r.police.length === mostPolice && mostPolice > 0 && measured.length > 1) {
      pros.push("Most police coverage of all the routes offered")
    }
    if (r.hospitals.length === mostHospitals && mostHospitals > 0 && measured.length > 1) {
      pros.push("Best emergency medical access of the routes offered")
    }

    if (r.metro.length > 0 || r.petrol.length > 0) {
      const parts: string[] = []
      if (r.metro.length) parts.push(`${r.metro.length} metro`)
      if (r.petrol.length) parts.push(`${r.petrol.length} petrol`)
      pros.push(`Passes ${parts.join(" and ")} — busier, less isolated stretches`)
    }

    if (r.safetyScore === bestSafety && measured.length > 1 && bestSafety > 0) {
      pros.push(`Highest emergency-service coverage score (${r.safetyScore}/100)`)
    } else if (r.safetyScore < bestSafety) {
      cons.push(
        `Lower emergency-service coverage than the best route (${r.safetyScore} vs ${bestSafety}/100)`,
      )
    }

    if (r.traffic.reported) {
      if (r.traffic.delaySeconds === leastDelay && measured.length > 1) {
        pros.push(
          leastDelay > 60
            ? `Lightest traffic of the routes offered (+${Math.round(leastDelay / 60)} min)`
            : "Lightest traffic of the routes offered",
        )
      } else if (r.traffic.level === "heavy" || r.traffic.level === "moderate") {
        cons.push(`${r.traffic.label} right now`)
      }
    }

    return {
      ...r,
      kind,
      color: ROUTE_KIND_COLOR[kind],
      pros,
      cons,
    }
  })
}

// ==========================================
// Carrying the choice to the tracking screen
// ==========================================
//
// The Journey schema has `recommendedRoute` but no "route the user picked",
// and adding one would be a backend change. So the choice is remembered in the
// browser, keyed by journey id, and the tracking screen reads it as its
// starting selection. Session-scoped: it belongs to this journey, not to the
// device.

const CHOICE_KEY = "sheild.route.choice"

export function rememberRouteChoice(journeyId: string, index: number) {
  if (typeof window === "undefined" || !journeyId) return
  try {
    sessionStorage.setItem(CHOICE_KEY, JSON.stringify({ journeyId, index }))
  } catch {
    /* private mode; the tracking screen falls back to the recommendation */
  }
}

export function recallRouteChoice(journeyId: string | undefined): number | null {
  if (typeof window === "undefined" || !journeyId) return null
  try {
    const raw = sessionStorage.getItem(CHOICE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { journeyId?: string; index?: number }
    if (parsed?.journeyId !== journeyId) return null
    return typeof parsed.index === "number" ? parsed.index : null
  } catch {
    return null
  }
}

// ==========================================
// Fields the backend does not collect
// ==========================================
//
// Named explicitly so the UI can render the column and say what it is, instead
// of leaving a blank cell that reads as "zero risk" or quietly dropping a
// metric the user was told to expect.
//
// Adding either would mean a new data source and a backend change:
//   crime     — no crime dataset is integrated anywhere in SHEild
//   lighting  — street-lighting data is not available from Google Places or
//               Directions; it needs an OSM `lit=*` extract or a council feed

export const UNTRACKED = {
  crime: {
    label: "Crime risk",
    reason:
      "SHEild has no crime dataset. Showing a figure here would be inventing one.",
  },
  lighting: {
    label: "Street lighting",
    reason:
      "Lighting isn't published by the maps provider. It needs an OpenStreetMap lit=* extract or a council feed.",
  },
} as const
