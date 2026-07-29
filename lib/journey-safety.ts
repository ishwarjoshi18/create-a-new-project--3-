// Journey Safety Engine.
//
// Rates a whole journey 0-100 from the conditions it is actually being made
// under. It sits between the two ratings SHEild already had, and replaces
// neither:
//
//   journey.safetyScore        the ROUTE, scored once at journey start from
//                              emergency-service coverage (backend)
//   assessRisk (predictive.ts) the MOMENT, from live device signals — GPS
//                              health, battery, connectivity
//   this module                the JOURNEY: route conditions, the community's
//                              reports along it, the hour, the weather, the
//                              mode of travel, its length, and who is watching
//
// Every number here is derived from data SHEild genuinely holds. There is no
// random component and no model: the score starts at 100 and each factor moves
// it by a fixed, published amount, so the card can show its own arithmetic and
// a user can disagree with a specific line rather than with a black box.
//
// Where an input cannot be measured it is marked `measured: false` and moves
// the score by nothing — an unavailable signal lowers CONFIDENCE, never the
// score. A desktop browser with no weather feed must not read as "safer".
//
// Deliberately pure, so it can be reasoned about without a browser or a map.

import { useEffect, useMemo, useState } from "react"

import { haversine } from "./navigation"
import { decodePolyline, type LatLng } from "./polyline"
// Night hours and the severe-weather pattern are shared with the predictive
// engine rather than restated. Two safety ratings on the same screen that
// disagreed about whether it was night, or whether it was raining, would be
// worse than either of them alone.
import {
  NIGHT_END_HOUR,
  NIGHT_START_HOUR,
  SEVERE_WEATHER,
  isNightHour,
} from "./predictive"
import type { Incident, IncidentCategory, NearbyPlace, TravelMode } from "./types"

// ==========================================
// Bands
// ==========================================

export type SafetyBand = "green" | "yellow" | "red"

export const BAND_GREEN_MIN = 70
export const BAND_YELLOW_MIN = 40

export function bandFor(score: number): SafetyBand {
  if (score >= BAND_GREEN_MIN) return "green"
  if (score >= BAND_YELLOW_MIN) return "yellow"
  return "red"
}

export const BAND_LABEL: Record<SafetyBand, string> = {
  green: "Safe",
  yellow: "Stay alert",
  red: "Unsafe",
}

export const BAND_TONE: Record<
  SafetyBand,
  { text: string; bg: string; ring: string; bar: string; stroke: string }
> = {
  green: {
    text: "text-emerald-300",
    bg: "bg-emerald-500/10",
    ring: "ring-emerald-500/40",
    bar: "bg-emerald-400",
    stroke: "#34D399",
  },
  yellow: {
    text: "text-amber-300",
    bg: "bg-amber-400/10",
    ring: "ring-amber-400/45",
    bar: "bg-amber-400",
    stroke: "#FBBF24",
  },
  red: {
    text: "text-rose-300",
    bg: "bg-rose-500/10",
    ring: "ring-rose-500/50",
    bar: "bg-rose-400",
    stroke: "#FB7185",
  },
}

// ==========================================
// Factors
// ==========================================

export type SafetyFactorId =
  | "time-of-day"
  | "crime-reports"
  | "community-reports"
  | "lighting"
  | "deviation"
  | "weather"
  | "travel-mode"
  | "duration"
  | "guardians"
  | "emergency-services"
  | "sos"

export type SafetyFactor = {
  id: SafetyFactorId
  label: string
  detail: string
  // Signed contribution to the score. Negative lowers it.
  delta: number
  // False when the input could not be read at all. Such a factor contributes
  // nothing to the score and lowers confidence instead.
  measured: boolean
}

export type SafetySuggestion = {
  id: string
  text: string
  // Why this was raised, in plain language. A suggestion whose origin cannot
  // be named is indistinguishable from a guess.
  why: string
  priority: number
  tone: "info" | "warning" | "danger"
  because: SafetyFactorId
  href?: string
}

export type JourneySafety = {
  score: number
  band: SafetyBand
  label: string
  headline: string
  factors: SafetyFactor[]
  suggestions: SafetySuggestion[]
  // 0-100. How much of the input the app could actually measure.
  confidence: number
  // What the community reported along this route, for the detail panel.
  nearby: {
    total: number
    crime: number
    lighting: number
    other: number
    // The single worst-rated street near the route, when one stands out.
    worstRoad: string | null
  }
  at: number
}

// ==========================================
// Inputs
// ==========================================
//
// Nullable throughout on purpose: "not measured" and "measured as fine" are
// different states and the engine treats them differently.

export type JourneySafetyInput = {
  // Encoded polyline of the route being travelled. Empty means no route
  // geometry, so nothing can be matched along it.
  polyline: string

  // Community reports near the route. `null` means "not loaded yet" — the
  // engine reports the community factors as unmeasured rather than as clear.
  incidents: Incident[] | null

  hour: number
  weatherDescription: string | null
  travelMode: TravelMode | null | undefined

  // Planned duration from Directions, and how long the journey has actually
  // been running.
  plannedDurationSeconds: number | null
  elapsedSeconds: number | null

  offRoute: boolean
  offRouteMeters: number | null
  // Deviations already recorded on this journey, from the timeline.
  deviationCount: number

  guardianCount: number
  guardiansOnline: number
  guardianAcknowledged: boolean

  police: NearbyPlace[] | undefined
  hospitals: NearbyPlace[] | undefined

  emergency: boolean
}

export const EMPTY_SAFETY_INPUT: JourneySafetyInput = {
  polyline: "",
  incidents: null,
  hour: 12,
  weatherDescription: null,
  travelMode: null,
  plannedDurationSeconds: null,
  elapsedSeconds: null,
  offRoute: false,
  offRouteMeters: null,
  deviationCount: 0,
  guardianCount: 0,
  guardiansOnline: 0,
  guardianAcknowledged: false,
  police: undefined,
  hospitals: undefined,
  emergency: false,
}

// ==========================================
// Weights
// ==========================================
//
// Published as one table so the whole rating can be read at a glance and
// argued with. Nothing below is computed anywhere else.

export const WEIGHTS = {
  night: -14,
  twilight: -6,

  // Per report, and the most any one category may take off in total.
  crimeReport: -6,
  crimeCap: -24,
  lightingReportNight: -5,
  lightingReportDay: -2,
  lightingCap: -16,
  otherReport: -3,
  otherCap: -9,

  offRouteNow: -18,
  pastDeviation: -4,
  pastDeviationCap: -12,

  severeWeather: -10,

  // Exposure by mode: how much of the traveller is outside a locked vehicle.
  mode: {
    Walk: -8,
    Bike: -5,
    Auto: -3,
    Bus: -2,
    Cab: -1,
    Car: 0,
    Metro: 0,
  } as Record<TravelMode, number>,

  longJourney: -6,
  veryLongJourney: -10,
  overdue: -8,

  noGuardian: -20,
  guardianOffline: -8,
  guardianAcknowledged: 5,

  // Credit for real emergency services along the route, saturating at three
  // of each. Mirrors the backend's own weighting order (police above medical).
  policeCredit: 8,
  hospitalCredit: 4,
} as const

// How far from the route a report has to be to count as "on this route".
// Matches route-intel's corridor so the two never disagree about what is near.
export const INCIDENT_CORRIDOR_METERS = 400

// Reports older than this are history, not conditions.
export const INCIDENT_WINDOW_DAYS = 30

// Categories that describe a threat from a person, as distinct from a hazard.
const CRIME_CATEGORIES: IncidentCategory[] = [
  "harassment",
  "unsafe-area",
  "suspicious-activity",
]

const TWILIGHT_EVENING_HOUR = 19
const TWILIGHT_MORNING_HOUR = 7

const LONG_JOURNEY_SECONDS = 45 * 60
const VERY_LONG_JOURNEY_SECONDS = 90 * 60

// Re-exported so callers of this module do not have to know that the
// definition lives in the predictive engine.
export { isNightHour as isNight, NIGHT_START_HOUR, NIGHT_END_HOUR }

function isTwilight(hour: number): boolean {
  return (
    (hour >= TWILIGHT_EVENING_HOUR && hour < NIGHT_START_HOUR) ||
    (hour >= NIGHT_END_HOUR && hour < TWILIGHT_MORNING_HOUR)
  )
}

// ==========================================
// Corridor matching
// ==========================================

// One vertex roughly every 200 m. An overview polyline for a city journey runs
// to hundreds of points, and testing every one against every report on each
// render is O(n·m) for no extra accuracy at a 400 m radius.
const SAMPLE_STRIDE_METERS = 200

function samplePath(path: LatLng[]): LatLng[] {
  if (path.length <= 2) return path

  const out: LatLng[] = [path[0]]
  let carried = 0

  for (let i = 1; i < path.length; i++) {
    carried += haversine(path[i - 1], path[i])
    if (carried >= SAMPLE_STRIDE_METERS) {
      out.push(path[i])
      carried = 0
    }
  }

  const last = path[path.length - 1]
  if (out[out.length - 1] !== last) out.push(last)
  return out
}

/** Reports within the corridor of the sampled route, freshest first. */
export function incidentsAlongRoute(
  incidents: Incident[],
  sampled: LatLng[],
  now: number,
): Incident[] {
  if (!sampled.length) return []

  const cutoff = now - INCIDENT_WINDOW_DAYS * 24 * 60 * 60 * 1000

  return incidents
    .filter((incident) => {
      // Someone else already said this is no longer true.
      if (incident.status === "resolved" || incident.status === "disputed") return false
      if (new Date(incident.occurredAt).getTime() < cutoff) return false

      const { latitude, longitude } = incident.location
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false

      const point = { lat: latitude, lng: longitude }
      return sampled.some((vertex) => haversine(vertex, point) <= INCIDENT_CORRIDOR_METERS)
    })
    .sort(
      (a, b) =>
        new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    )
}

// A single unreviewed report is a claim; a corroborated one is closer to a
// fact. Weighting by that is what keeps one person's bad night from turning a
// street red for everybody.
function credibility(incident: Incident): number {
  switch (incident.verificationScore) {
    case "verified":
      return 1
    case "likely":
      return 0.75
    case "spam":
      return 0.1
    default:
      return 0.5
  }
}

/** The street named by the most credible report near the route, if any. */
function worstRoadFrom(incidents: Incident[]): string | null {
  let best: { road: string; weight: number } | null = null

  for (const incident of incidents) {
    const address = incident.location.address?.trim()
    if (!address) continue

    // First address component is the street. Anything longer is a full
    // postal address and is not what someone needs read back to them.
    const road = address.split(",")[0]?.trim()
    if (!road || road.length < 3) continue
    // A bare coordinate pair is not a road name.
    if (/^-?\d+\.\d+$/.test(road)) continue

    const weight =
      credibility(incident) * (CRIME_CATEGORIES.includes(incident.category) ? 2 : 1)

    if (!best || weight > best.weight) best = { road, weight }
  }

  return best?.road ?? null
}

// ==========================================
// The rating
// ==========================================

export function rateJourneySafety(
  input: JourneySafetyInput,
  now = Date.now(),
): JourneySafety {
  const factors: SafetyFactor[] = []
  const suggestions: SafetySuggestion[] = []

  const add = (factor: SafetyFactor) => factors.push(factor)
  const suggest = (suggestion: SafetySuggestion) => suggestions.push(suggestion)

  const night = isNightHour(input.hour)

  // ---- Time of day -------------------------------------------------------

  if (night) {
    add({
      id: "time-of-day",
      label: "Night travel",
      detail: "Between 10 PM and 5 AM, when footfall is lowest.",
      delta: WEIGHTS.night,
      measured: true,
    })
    suggest({
      id: "night-main-road",
      text: "Stay on main roads and avoid shortcuts.",
      why: "It is between 10 PM and 5 AM, when side streets are emptiest.",
      priority: 60,
      tone: "warning",
      because: "time-of-day",
    })
  } else if (isTwilight(input.hour)) {
    add({
      id: "time-of-day",
      label: "Low-light hours",
      detail: "Travelling around dusk or dawn.",
      delta: WEIGHTS.twilight,
      measured: true,
    })
  } else {
    add({
      id: "time-of-day",
      label: "Daylight hours",
      detail: "Travelling in daylight, when streets are busiest.",
      delta: 0,
      measured: true,
    })
  }

  // ---- Community reports along the route ---------------------------------

  const path = input.polyline ? decodePolyline(input.polyline) : []
  const sampled = samplePath(path)

  let crimeCount = 0
  let lightingCount = 0
  let otherCount = 0
  let worstRoad: string | null = null
  let nearbyTotal = 0

  if (input.incidents == null) {
    // Not loaded. Reported as unknown rather than as clear.
    add({
      id: "community-reports",
      label: "Community reports",
      detail: "Reports near this route haven't loaded yet.",
      delta: 0,
      measured: false,
    })
    add({
      id: "crime-reports",
      label: "Reported incidents",
      detail: "Not available yet.",
      delta: 0,
      measured: false,
    })
    add({
      id: "lighting",
      label: "Street lighting",
      detail: "Not available yet.",
      delta: 0,
      measured: false,
    })
  } else if (!sampled.length) {
    // Reports exist but there is no route geometry to match them against.
    add({
      id: "community-reports",
      label: "Community reports",
      detail: "No route geometry, so reports can't be matched to this journey.",
      delta: 0,
      measured: false,
    })
    add({
      id: "crime-reports",
      label: "Reported incidents",
      detail: "Needs a route to measure against.",
      delta: 0,
      measured: false,
    })
    add({
      id: "lighting",
      label: "Street lighting",
      detail: "Needs a route to measure against.",
      delta: 0,
      measured: false,
    })
  } else {
    const along = incidentsAlongRoute(input.incidents, sampled, now)
    nearbyTotal = along.length
    worstRoad = worstRoadFrom(along)

    let crimeWeight = 0
    let lightingWeight = 0
    let otherWeight = 0

    for (const incident of along) {
      const weight = credibility(incident)

      if (CRIME_CATEGORIES.includes(incident.category)) {
        crimeCount += 1
        crimeWeight += weight
      } else if (incident.category === "poor-lighting") {
        lightingCount += 1
        lightingWeight += weight
      } else {
        otherCount += 1
        otherWeight += weight
      }
    }

    // Poor lighting is a hazard after dark and a note in daylight. Scoring it
    // identically at noon and at midnight would be the same mistake as
    // ignoring it entirely.
    const lightingUnit = night
      ? WEIGHTS.lightingReportNight
      : WEIGHTS.lightingReportDay

    const crimeDelta = Math.max(
      WEIGHTS.crimeCap,
      Math.round(crimeWeight * WEIGHTS.crimeReport),
    )
    const lightingDelta = Math.max(
      WEIGHTS.lightingCap,
      Math.round(lightingWeight * lightingUnit),
    )
    const otherDelta = Math.max(
      WEIGHTS.otherCap,
      Math.round(otherWeight * WEIGHTS.otherReport),
    )

    add({
      id: "crime-reports",
      label: crimeCount ? "Incidents reported nearby" : "No incidents reported",
      detail: crimeCount
        ? `${crimeCount} harassment or unsafe-area report${crimeCount === 1 ? "" : "s"} within ${INCIDENT_CORRIDOR_METERS} m of this route in the last ${INCIDENT_WINDOW_DAYS} days.`
        : `Nobody has reported harassment or an unsafe area along this route in the last ${INCIDENT_WINDOW_DAYS} days.`,
      delta: crimeDelta,
      measured: true,
    })

    add({
      id: "lighting",
      label: lightingCount ? "Poor lighting reported" : "No lighting complaints",
      detail: lightingCount
        ? `${lightingCount} report${lightingCount === 1 ? "" : "s"} of broken or missing street lighting along this route${night ? " — and you are travelling at night" : ""}.`
        : "No broken or missing street lighting has been reported along this route.",
      delta: lightingDelta,
      measured: true,
    })

    add({
      id: "community-reports",
      label: "Other community reports",
      detail: otherCount
        ? `${otherCount} other report${otherCount === 1 ? "" : "s"} nearby — blockages, accidents and similar.`
        : "No other hazards reported along this route.",
      delta: otherDelta,
      measured: true,
    })

    if (crimeCount > 0 && worstRoad) {
      suggest({
        id: "avoid-road",
        text: `Avoid ${worstRoad} if you can — reports have been filed there.`,
        why: `${crimeCount} report${crimeCount === 1 ? "" : "s"} within ${INCIDENT_CORRIDOR_METERS} m of your route, the most credible of them on ${worstRoad}.`,
        priority: 88,
        tone: "danger",
        because: "crime-reports",
        href: "/community-map",
      })
    } else if (crimeCount > 0) {
      suggest({
        id: "reports-nearby",
        text: "Reports have been filed along this route — stay in busier stretches.",
        why: `${crimeCount} harassment or unsafe-area report${crimeCount === 1 ? "" : "s"} within ${INCIDENT_CORRIDOR_METERS} m of your route.`,
        priority: 82,
        tone: "warning",
        because: "crime-reports",
        href: "/community-map",
      })
    }

    if (lightingCount > 0 && night) {
      suggest({
        id: "lighting-night",
        text: "Stretches of this route are reported unlit. Keep to the main road.",
        why: `${lightingCount} lighting report${lightingCount === 1 ? "" : "s"} along a route you are travelling after dark.`,
        priority: 76,
        tone: "warning",
        because: "lighting",
      })
    }
  }

  // ---- Deviation ---------------------------------------------------------

  if (input.offRoute) {
    add({
      id: "deviation",
      label: "Off the planned route",
      detail:
        input.offRouteMeters != null
          ? `You are ${Math.round(input.offRouteMeters)} m from the route this journey was scored against.`
          : "Your position no longer matches the planned route.",
      delta: WEIGHTS.offRouteNow,
      measured: true,
    })
    suggest({
      id: "deviation-back",
      text: "Return to the planned route, or let SHEild recalculate one.",
      why: "The safety rating and the nearby help on this screen were all measured along the route you left.",
      priority: 90,
      tone: "danger",
      because: "deviation",
    })
  } else if (input.deviationCount > 0) {
    add({
      id: "deviation",
      label: "Earlier deviations",
      detail: `This journey has left the planned route ${input.deviationCount} time${input.deviationCount === 1 ? "" : "s"}.`,
      delta: Math.max(
        WEIGHTS.pastDeviationCap,
        input.deviationCount * WEIGHTS.pastDeviation,
      ),
      measured: true,
    })
  } else {
    add({
      id: "deviation",
      label: "On route",
      detail: "Your position matches the route you set out on.",
      delta: 0,
      measured: true,
    })
  }

  // ---- Weather -----------------------------------------------------------

  if (input.weatherDescription == null) {
    add({
      id: "weather",
      label: "Weather",
      detail: "No live weather is available for this route.",
      delta: 0,
      measured: false,
    })
  } else if (SEVERE_WEATHER.test(input.weatherDescription)) {
    add({
      id: "weather",
      label: "Severe weather",
      detail: `${input.weatherDescription} — visibility and stopping distance are reduced, and fewer people are out.`,
      delta: WEIGHTS.severeWeather,
      measured: true,
    })
    suggest({
      id: "weather-slow",
      text: `${input.weatherDescription} on your route — allow extra time.`,
      why: "Live weather for this route reports conditions that cut visibility and empty the streets.",
      priority: 55,
      tone: "warning",
      because: "weather",
    })
  } else {
    add({
      id: "weather",
      label: "Clear conditions",
      detail: `${input.weatherDescription} on your route.`,
      delta: 0,
      measured: true,
    })
  }

  // ---- Travel mode -------------------------------------------------------

  if (!input.travelMode) {
    add({
      id: "travel-mode",
      label: "Travel mode",
      detail: "No travel mode was recorded for this journey.",
      delta: 0,
      measured: false,
    })
  } else {
    const delta = WEIGHTS.mode[input.travelMode] ?? 0
    const onFoot = input.travelMode === "Walk" || input.travelMode === "Bike"

    add({
      id: "travel-mode",
      label: `Travelling by ${input.travelMode}`,
      detail: onFoot
        ? "On foot or two wheels, with no vehicle between you and your surroundings."
        : delta < 0
          ? "Partly enclosed transport."
          : "Enclosed transport, with the lowest exposure.",
      delta,
      measured: true,
    })

    if (onFoot && night) {
      suggest({
        id: "walk-night",
        text: "Walking at night — share your live location with a guardian.",
        why: `You are travelling by ${input.travelMode} between 10 PM and 5 AM, the combination with the least cover.`,
        priority: 78,
        tone: "warning",
        because: "travel-mode",
        href: "/guardian",
      })
    }
  }

  // ---- Duration ----------------------------------------------------------

  const planned = input.plannedDurationSeconds
  const elapsed = input.elapsedSeconds

  if (planned == null && elapsed == null) {
    add({
      id: "duration",
      label: "Journey length",
      detail: "No duration is recorded for this journey.",
      delta: 0,
      measured: false,
    })
  } else {
    // Running well past the estimate is a distinct signal from simply being a
    // long journey, and it is the one worth telling a guardian about.
    const overdue =
      planned != null && elapsed != null && elapsed > planned * 1.5 && planned > 300

    const reference = elapsed ?? planned ?? 0
    let delta = 0
    let label = "Short journey"
    let detail = "Under 45 minutes."

    if (reference >= VERY_LONG_JOURNEY_SECONDS) {
      delta = WEIGHTS.veryLongJourney
      label = "Long journey"
      detail = `${Math.round(reference / 60)} minutes — a long time to be tracked continuously.`
    } else if (reference >= LONG_JOURNEY_SECONDS) {
      delta = WEIGHTS.longJourney
      label = "Extended journey"
      detail = `${Math.round(reference / 60)} minutes of travel.`
    }

    if (overdue) {
      delta += WEIGHTS.overdue
      label = "Running late"
      detail = `${Math.round((elapsed ?? 0) / 60)} minutes elapsed against an estimate of ${Math.round((planned ?? 0) / 60)}.`

      suggest({
        id: "overdue-checkin",
        text: "You are well past your estimated arrival — check in with a guardian.",
        why: `This journey estimated ${Math.round((planned ?? 0) / 60)} minutes and has been running ${Math.round((elapsed ?? 0) / 60)}.`,
        priority: 72,
        tone: "warning",
        because: "duration",
        href: "/guardian",
      })
    }

    add({ id: "duration", label, detail, delta, measured: true })
  }

  // ---- Guardian availability ---------------------------------------------

  if (input.guardianCount === 0) {
    add({
      id: "guardians",
      label: "No guardian linked",
      detail: "Nobody would be alerted if something went wrong on this journey.",
      delta: WEIGHTS.noGuardian,
      measured: true,
    })
    suggest({
      id: "add-guardian",
      text: "Add a guardian — nobody is set to be alerted right now.",
      why: "An SOS raised on this journey would have no one to reach.",
      priority: 95,
      tone: "danger",
      because: "guardians",
      href: "/guardian",
    })
  } else if (input.guardiansOnline === 0 && !input.guardianAcknowledged) {
    add({
      id: "guardians",
      label: "No guardian watching",
      detail: `${input.guardianCount} guardian${input.guardianCount === 1 ? "" : "s"} linked, but none has this journey open.`,
      delta: WEIGHTS.guardianOffline,
      measured: true,
    })
    suggest({
      id: "notify-guardian",
      text: "Your guardian should be notified — nobody has opened this journey.",
      why: `${input.guardianCount} guardian${input.guardianCount === 1 ? " is" : "s are"} linked, but none is currently watching.`,
      priority: 70,
      tone: "warning",
      because: "guardians",
      href: "/guardian",
    })
  } else {
    add({
      id: "guardians",
      label: input.guardianAcknowledged
        ? "Guardian acknowledged"
        : `${input.guardiansOnline} guardian${input.guardiansOnline === 1 ? "" : "s"} watching`,
      detail: input.guardianAcknowledged
        ? "A guardian has opened this journey and is following along."
        : "Your live location is reaching someone right now.",
      delta: input.guardianAcknowledged ? WEIGHTS.guardianAcknowledged : 0,
      measured: true,
    })
  }

  // ---- Emergency services along the route --------------------------------

  const police = (input.police ?? []).filter((p) => p.latitude != null)
  const hospitals = (input.hospitals ?? []).filter((p) => p.latitude != null)

  if (!input.police && !input.hospitals) {
    add({
      id: "emergency-services",
      label: "Emergency services",
      detail: "Nearby services haven't been looked up for this journey.",
      delta: 0,
      measured: false,
    })
  } else {
    const policeCredit = Math.round(
      Math.min(police.length / 3, 1) * WEIGHTS.policeCredit,
    )
    const hospitalCredit = Math.round(
      Math.min(hospitals.length / 3, 1) * WEIGHTS.hospitalCredit,
    )
    const credit = policeCredit + hospitalCredit

    add({
      id: "emergency-services",
      label: credit > 0 ? "Emergency services nearby" : "No emergency services nearby",
      detail:
        credit > 0
          ? `${police.length} police station${police.length === 1 ? "" : "s"} and ${hospitals.length} hospital${hospitals.length === 1 ? "" : "s"} recorded around this journey.`
          : "No police station or hospital was found around this journey.",
      delta: credit,
      measured: true,
    })
  }

  // ---- Emergency ---------------------------------------------------------
  //
  // An active SOS is not a factor among factors. It is the answer.

  if (input.emergency) {
    add({
      id: "sos",
      label: "Emergency SOS active",
      detail: "An SOS has been raised on this journey.",
      delta: -100,
      measured: true,
    })
    suggest({
      id: "sos-now",
      text: "Emergency active — move towards people and light, and keep your phone unlocked.",
      why: "An SOS is open on this journey and your guardians have been alerted.",
      priority: 100,
      tone: "danger",
      because: "sos",
    })
  }

  // ==========================================
  // Score
  // ==========================================

  const raw = factors.reduce(
    (total, factor) => total + (factor.measured ? factor.delta : 0),
    100,
  )
  const score = input.emergency ? 0 : Math.max(0, Math.min(100, Math.round(raw)))
  const band = input.emergency ? "red" : bandFor(score)

  // ==========================================
  // Confidence
  // ==========================================
  //
  // The share of factors the app could actually measure. A rating built on
  // three of ten inputs is not wrong, but it should not be presented with the
  // same certainty as one built on all ten.

  const measurable = factors.filter((factor) => factor.measured).length
  const confidence = factors.length
    ? Math.round((measurable / factors.length) * 100)
    : 0

  // ==========================================
  // Narrative
  // ==========================================

  // Always worth offering while a journey is running, but ranked below every
  // active risk so it never crowds one out.
  if (!suggestions.some((s) => s.id === "share-location")) {
    suggest({
      id: "share-location",
      text: "Keep your live location shared until you confirm arrival.",
      why: "Your guardians can only act on what they can see.",
      priority: 15,
      tone: "info",
      because: "guardians",
    })
  }

  suggestions.sort((a, b) => b.priority - a.priority)

  // Heaviest deduction first: the line that actually drove the score.
  const ranked = [...factors]
    .filter((factor) => factor.measured && factor.delta < 0)
    .sort((a, b) => a.delta - b.delta)

  const headline = buildHeadline(band, score, ranked, input)

  return {
    score,
    band,
    label: BAND_LABEL[band],
    headline,
    factors: [...factors].sort((a, b) => a.delta - b.delta),
    suggestions,
    confidence,
    nearby: {
      total: nearbyTotal,
      crime: crimeCount,
      lighting: lightingCount,
      other: otherCount,
      worstRoad,
    },
    at: now,
  }
}

function buildHeadline(
  band: SafetyBand,
  score: number,
  ranked: SafetyFactor[],
  input: JourneySafetyInput,
): string {
  if (input.emergency) {
    return "Emergency in progress — this journey is being treated as unsafe."
  }

  if (!ranked.length) {
    return `Nothing is working against this journey. Score ${score}.`
  }

  const top = ranked[0].label.toLowerCase()

  switch (band) {
    case "red":
      return `This journey is becoming unsafe — ${top} is the biggest factor.`
    case "yellow":
      return `Worth staying alert: ${top}.`
    default:
      return `This journey looks safe, with one note: ${top}.`
  }
}

// ==========================================
// Continuous evaluation
// ==========================================

/**
 * Re-rates on every input change *and* on a timer, so factors that are purely
 * a function of elapsed time — a journey running past its estimate, the clock
 * crossing into night — move the score on their own rather than waiting for
 * the next GPS fix.
 */
export function useJourneySafety(
  input: JourneySafetyInput,
  { intervalMs = 30000 }: { intervalMs?: number } = {},
): JourneySafety {
  const [tick, setTick] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])

  return useMemo(() => rateJourneySafety(input, tick), [input, tick])
}
