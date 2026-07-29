// Predictive safety intelligence.
//
// The backend's /api/ai/journey-risk rates a *route* — it answers "is this a
// safe way to go?" before you leave, and it is unchanged. This rates the
// *moment*: it runs continuously against live signals the server never sees
// (GPS health, battery, connectivity, whether a guardian is actually watching)
// and escalates while the journey is in progress.
//
// Deliberately deterministic and pure. A safety rating that a user cannot
// interrogate is worthless, so every level comes with the exact signals that
// produced it, and `assessRisk` can be reasoned about without a browser.

import { useEffect, useMemo, useState } from "react"

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"

export type RiskSignalId =
  | "sos"
  | "deviation"
  | "long-stop"
  | "night"
  | "rain"
  | "unsafe-area"
  | "no-guardian-ack"
  | "gps-loss"
  | "network-loss"
  | "low-battery"

export type RiskSignal = {
  id: RiskSignalId
  label: string
  detail: string
  // Contribution to the 0-100 risk score.
  weight: number
}

export type Recommendation = {
  id: string
  text: string
  // Ranked: the card leads with the highest priority as "recommended action".
  priority: number
  href?: string
  // Which signal produced this. A recommendation whose origin cannot be named
  // is indistinguishable from a guess, so every one carries the id of the
  // signal that raised it and a plain-language reason.
  because: RiskSignalId
  why: string
  // Said aloud when the companion speaks up on its own. Absent for
  // recommendations that are only worth reading.
  spoken?: string
}

export type RiskAssessment = {
  level: RiskLevel
  score: number
  // 0-100. Reflects how much of the input the device could actually measure,
  // not how bad the situation is.
  confidence: number
  headline: string
  reasoning: RiskSignal[]
  recommendations: Recommendation[]
  action: string
  at: number
}

// ==========================================
// Inputs
// ==========================================
//
// Every field is nullable on purpose: a browser that cannot report battery,
// or a device that has not produced a GPS fix yet, must lower confidence
// rather than silently count as "fine".

export type PredictiveInput = {
  journeyActive: boolean
  emergency: boolean

  // Navigation
  offRoute: boolean
  offRouteMeters: number | null
  remainingMeters: number | null

  // Movement. `stoppedForMs` is how long the position has not meaningfully
  // changed while the journey is still running.
  speedKmh: number | null
  stoppedForMs: number | null

  // Environment
  hour: number
  weatherDescription: string | null
  baseRiskLevel: "Low" | "Medium" | "High" | null
  safetyScore: number | null
  nearestSafePlace: { name: string; type: string; meters: number } | null

  // Device
  gpsAgeMs: number | null
  online: boolean
  batteryLevel: number | null
  batteryCharging: boolean

  // Guardian circle
  guardianCount: number
  guardiansOnline: number
  acknowledgedAt: number | null
  journeyStartedAt: number | null
}

export const EMPTY_INPUT: PredictiveInput = {
  journeyActive: false,
  emergency: false,
  offRoute: false,
  offRouteMeters: null,
  remainingMeters: null,
  speedKmh: null,
  stoppedForMs: null,
  hour: 12,
  weatherDescription: null,
  baseRiskLevel: null,
  safetyScore: null,
  nearestSafePlace: null,
  gpsAgeMs: null,
  online: true,
  batteryLevel: null,
  batteryCharging: false,
  guardianCount: 0,
  guardiansOnline: 0,
  acknowledgedAt: null,
  journeyStartedAt: null,
}

// ==========================================
// Thresholds
// ==========================================

// A stop shorter than this is a traffic light, not a situation.
export const LONG_STOP_MS = 5 * 60 * 1000
// No fix for this long means the position on the guardian's map is fiction.
export const GPS_STALE_MS = 90 * 1000
// How long a journey may run before an unwatched circle becomes a real gap.
export const ACK_GRACE_MS = 3 * 60 * 1000
export const NIGHT_START_HOUR = 22
export const NIGHT_END_HOUR = 5

// Exported so the Journey Safety Engine tests weather against the same
// pattern. Two safety ratings that disagree about whether it is raining would
// be worse than either of them alone.
export const SEVERE_WEATHER = /rain|storm|thunder|hail|snow|fog|mist|squall/i

export function isNightHour(hour: number): boolean {
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR
}

function levelFor(score: number): RiskLevel {
  if (score >= 75) return "CRITICAL"
  if (score >= 45) return "HIGH"
  if (score >= 20) return "MEDIUM"
  return "LOW"
}

function formatMeters(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`
}

function formatMinutes(ms: number): string {
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

// ==========================================
// Assessment
// ==========================================

export function assessRisk(input: PredictiveInput, now = Date.now()): RiskAssessment {
  const reasoning: RiskSignal[] = []
  const recommendations: Recommendation[] = []

  const add = (signal: RiskSignal) => reasoning.push(signal)
  const recommend = (recommendation: Recommendation) =>
    recommendations.push(recommendation)

  // ---- Emergency overrides everything else -------------------------------
  if (input.emergency) {
    add({
      id: "sos",
      label: "Emergency SOS active",
      detail: "An SOS has been raised on this journey and guardians are alerted.",
      weight: 100,
    })
    recommend({
      id: "sos-call",
      text: input.nearestSafePlace
        ? `Head to ${input.nearestSafePlace.name} — ${formatMeters(input.nearestSafePlace.meters)} away.`
        : "Stay where people are and keep your phone unlocked.",
      priority: 100,
      because: "sos",
      why: "An SOS is active on this journey, so the priority is reaching people and light.",
      spoken: input.nearestSafePlace
        ? `Emergency active. Nearest safe place is ${input.nearestSafePlace.name}, ${formatMeters(input.nearestSafePlace.meters)} away.`
        : "Emergency active. Move towards people and light.",
    })
    recommend({
      id: "sos-guardian",
      text: "Call a guardian now.",
      priority: 95,
      href: "/guardian",
      because: "sos",
      why: "Your guardians already have your location; a voice call is the fastest way to get help moving.",
    })
  }

  // ---- Route deviation ---------------------------------------------------
  if (input.offRoute) {
    const distance = input.offRouteMeters
    add({
      id: "deviation",
      label: "Route deviation",
      detail: distance
        ? `You are ${formatMeters(distance)} off the route you set out on.`
        : "Your position no longer matches the planned route.",
      weight: distance != null && distance > 400 ? 30 : 22,
    })
    recommend({
      id: "dev-main",
      text: "Stay on the main road.",
      priority: 80,
      because: "deviation",
      why: distance
        ? `Your position is ${formatMeters(distance)} from the route you planned, so SHEild can no longer vouch for what is ahead.`
        : "Your position no longer matches the planned route.",
      spoken: "You have left the planned route. Stay on the main road.",
    })
    recommend({
      id: "dev-switch",
      text: "Switch to a safer route from the route list.",
      priority: 62,
      because: "deviation",
      why: "The alternatives below were scored for safety when this journey started.",
    })
  }

  // ---- Long stop ---------------------------------------------------------
  if (input.journeyActive && input.stoppedForMs != null && input.stoppedForMs >= LONG_STOP_MS) {
    add({
      id: "long-stop",
      label: "Long stop",
      detail: `You have not moved for ${formatMinutes(input.stoppedForMs)}.`,
      weight: input.stoppedForMs >= LONG_STOP_MS * 3 ? 26 : 18,
    })
    recommend({
      id: "stop-checkin",
      text: "Message a guardian so they know this stop is deliberate.",
      priority: 70,
      href: "/guardian",
      because: "long-stop",
      why: `You have not moved for ${formatMinutes(input.stoppedForMs ?? 0)}, which your guardians can see but cannot explain.`,
      spoken: "You have been stopped for a while. Your guardians can see this.",
    })
  }

  // ---- Night travel ------------------------------------------------------
  if (isNightHour(input.hour)) {
    add({
      id: "night",
      label: "Night travel",
      detail: "Travelling between 10 PM and 5 AM carries higher risk.",
      weight: 12,
    })
    recommend({
      id: "night-lit",
      text: "Prefer well-lit main roads over shortcuts.",
      priority: 40,
      because: "night",
      why: "It is between 10 PM and 5 AM, when footfall drops and visibility is lowest.",
    })
  }

  // ---- Weather -----------------------------------------------------------
  const weather = input.weatherDescription ?? ""
  if (SEVERE_WEATHER.test(weather)) {
    add({
      id: "rain",
      label: "Severe weather",
      detail: `${weather} on your route — visibility and stopping distance are reduced.`,
      weight: 12,
    })
    recommend({
      id: "rain-slow",
      text: `Heavy weather detected (${weather}). Slow down and allow extra time.`,
      priority: 55,
      because: "rain",
      why: `Live weather on your route reports ${weather}, which cuts visibility and lengthens stopping distance.`,
      spoken: `${weather} on your route. Slow down and allow extra time.`,
    })
  }

  // ---- Unsafe area -------------------------------------------------------
  const lowCoverage = input.safetyScore != null && input.safetyScore < 40
  if (input.baseRiskLevel === "High" || lowCoverage) {
    add({
      id: "unsafe-area",
      label: "Low safety coverage",
      detail:
        input.safetyScore != null
          ? `Safety infrastructure around this route scores ${input.safetyScore}/100.`
          : "This area is rated higher-risk by SHEild's route analysis.",
      weight: input.baseRiskLevel === "High" && lowCoverage ? 26 : 20,
    })
    if (input.nearestSafePlace) {
      recommend({
        id: "safe-place",
        text: `Nearest safe place is ${input.nearestSafePlace.name} (${input.nearestSafePlace.type}), ${formatMeters(input.nearestSafePlace.meters)} away.`,
        priority: 75,
        because: "unsafe-area",
        why: "Measured from your live position, not from where the journey started.",
      })
    }
  }

  // ---- Guardian acknowledgement -----------------------------------------
  const runningFor =
    input.journeyStartedAt != null ? now - input.journeyStartedAt : null
  const unwatched =
    input.journeyActive &&
    input.acknowledgedAt == null &&
    input.guardiansOnline === 0 &&
    (runningFor == null || runningFor > ACK_GRACE_MS)

  if (input.journeyActive && input.guardianCount === 0) {
    add({
      id: "no-guardian-ack",
      label: "No guardian linked",
      detail: "Nobody is set up to be alerted if something goes wrong.",
      weight: 20,
    })
    recommend({
      id: "add-guardian",
      text: "Add a guardian so someone is alerted automatically.",
      priority: 85,
      href: "/guardian",
      because: "no-guardian-ack",
      why: "No guardian is linked, so an SOS would have nobody to reach.",
    })
  } else if (unwatched) {
    add({
      id: "no-guardian-ack",
      label: "Guardian has not acknowledged",
      detail: "No guardian has opened this journey yet.",
      weight: 14,
    })
    recommend({
      id: "ack-nudge",
      text: "Your guardian hasn't viewed your journey. Consider calling them.",
      priority: 65,
      href: "/guardian",
      because: "no-guardian-ack",
      why: runningFor
        ? `This journey has been running ${formatMinutes(runningFor)} and no guardian has opened it.`
        : "No guardian has opened this journey yet.",
      spoken: "Your guardian has not viewed your journey yet.",
    })
  }

  // ---- GPS ---------------------------------------------------------------
  if (input.journeyActive && input.gpsAgeMs != null && input.gpsAgeMs > GPS_STALE_MS) {
    add({
      id: "gps-loss",
      label: "GPS signal lost",
      detail: `No position fix for ${formatMinutes(input.gpsAgeMs)} — guardians are seeing an old location.`,
      weight: 16,
    })
    recommend({
      id: "gps-open",
      text: "Move into the open so your location reaches your guardians again.",
      priority: 72,
      because: "gps-loss",
      why: `The last position fix is ${formatMinutes(input.gpsAgeMs ?? 0)} old, so the dot your guardians see is stale.`,
      spoken: "GPS signal is weak. Your guardians are seeing an old location.",
    })
  }

  // ---- Network -----------------------------------------------------------
  if (!input.online) {
    add({
      id: "network-loss",
      label: "Network lost",
      detail: "Your device is offline, so live updates are not reaching anyone.",
      weight: 14,
    })
    recommend({
      id: "net-signal",
      text: "Move to an area with signal, or call a guardian directly.",
      priority: 74,
      because: "network-loss",
      why: "Your device is offline, so nothing - not even an SOS - is reaching the server.",
      spoken: "You are offline. Your location is not reaching your guardians.",
    })
  }

  // ---- Battery -----------------------------------------------------------
  if (input.batteryLevel != null && input.batteryLevel <= 0.15 && !input.batteryCharging) {
    add({
      id: "low-battery",
      label: "Low battery",
      detail: `${Math.round(input.batteryLevel * 100)}% left. Tracking stops when the phone does.`,
      weight: 8,
    })
    recommend({
      id: "battery",
      text: "Charge your phone or switch on battery saver.",
      priority: 48,
      because: "low-battery",
      why: `Battery is at ${Math.round((input.batteryLevel ?? 0) * 100)}%, and tracking ends when the phone does.`,
      spoken: "Battery is low. Tracking stops when your phone does.",
    })
  }

  // ==========================================
  // Score
  // ==========================================
  //
  // Additive with a cap. Risk factors genuinely compound — off-route at night
  // in the rain is worse than any one of them — but the sum is clamped so a
  // pile of minor signals cannot reach CRITICAL on its own.

  const rawScore = reasoning.reduce((sum, signal) => sum + signal.weight, 0)
  const score = Math.min(100, Math.round(rawScore))
  const level = input.emergency ? "CRITICAL" : levelFor(score)

  // ==========================================
  // Confidence
  // ==========================================
  //
  // How much of the picture the device could actually see. A desktop browser
  // with no battery API, no GPS and no weather is not "safe" — it is unknown,
  // and the card says so rather than projecting false certainty.

  const observable = [
    input.gpsAgeMs != null,
    input.speedKmh != null,
    input.batteryLevel != null,
    input.weatherDescription != null,
    input.baseRiskLevel != null,
    input.remainingMeters != null,
    input.guardianCount > 0,
  ]
  const measured = observable.filter(Boolean).length
  const confidence = input.emergency
    ? 99
    : Math.round(45 + (measured / observable.length) * 50)

  // ==========================================
  // Narrative
  // ==========================================

  // Where the nearest help actually is, offered whenever it is known rather
  // than only once something has already gone wrong. It ranks below every
  // active-risk recommendation, so it informs without crowding them out.
  if (input.nearestSafePlace && !recommendations.some((r) => r.id === "safe-place")) {
    recommend({
      id: "nearest-help",
      text: `Nearest ${input.nearestSafePlace.type.toLowerCase()}: ${input.nearestSafePlace.name}, ${formatMeters(input.nearestSafePlace.meters)} away.`,
      priority: 20,
      because: "unsafe-area",
      why: "Measured from your live position along this route, so it stays true as you move.",
    })
  }

  recommendations.sort((a, b) => b.priority - a.priority)

  const headline = buildHeadline(level, reasoning, input)
  const action =
    recommendations[0]?.text ??
    (input.journeyActive
      ? "Keep going. Confirm your safe arrival when you get there."
      : "Start a journey to begin live safety monitoring.")

  return {
    level,
    score,
    confidence,
    headline,
    // Heaviest signal first: the reason that actually drove the rating.
    reasoning: [...reasoning].sort((a, b) => b.weight - a.weight),
    recommendations,
    action,
    at: now,
  }
}

function buildHeadline(
  level: RiskLevel,
  reasoning: RiskSignal[],
  input: PredictiveInput,
): string {
  if (input.emergency) return "Emergency in progress — help is being directed to you."

  if (!input.journeyActive) return "No active journey to monitor."

  if (!reasoning.length) {
    return "Everything looks normal. You are on route and being tracked."
  }

  const top = [...reasoning].sort((a, b) => b.weight - a.weight)[0]

  switch (level) {
    case "CRITICAL":
      return `Multiple risks are active right now — ${top.label.toLowerCase()} is the most urgent.`
    case "HIGH":
      return `Elevated risk: ${top.label.toLowerCase()}.`
    case "MEDIUM":
      return `Worth watching: ${top.label.toLowerCase()}.`
    default:
      return `Mostly clear, with one note: ${top.label.toLowerCase()}.`
  }
}

// ==========================================
// Continuous evaluation
// ==========================================

/**
 * Re-runs the assessment on every input change *and* on a timer, so signals
 * that are purely a function of elapsed time — a stop getting longer, GPS
 * going stale, a guardian never acknowledging — escalate on their own rather
 * than waiting for the next position update.
 */
export function usePredictiveRisk(
  input: PredictiveInput,
  { intervalMs = 10000 }: { intervalMs?: number } = {},
): RiskAssessment {
  const [tick, setTick] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])

  return useMemo(() => assessRisk(input, tick), [input, tick])
}

// ==========================================
// Presentation
// ==========================================

export const RISK_TONE: Record<
  RiskLevel,
  { text: string; bg: string; ring: string; bar: string }
> = {
  LOW: {
    text: "text-emerald-300",
    bg: "bg-emerald-500/10",
    ring: "ring-emerald-500/40",
    bar: "bg-emerald-400",
  },
  MEDIUM: {
    text: "text-amber-300",
    bg: "bg-amber-400/10",
    ring: "ring-amber-400/40",
    bar: "bg-amber-400",
  },
  HIGH: {
    text: "text-orange-300",
    bg: "bg-orange-500/10",
    ring: "ring-orange-500/40",
    bar: "bg-orange-400",
  },
  CRITICAL: {
    text: "text-rose-300",
    bg: "bg-rose-500/10",
    ring: "ring-rose-500/50",
    bar: "bg-rose-400",
  },
}

export const RISK_ORDER: RiskLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]

export function isEscalation(from: RiskLevel | null, to: RiskLevel): boolean {
  if (!from) return false
  return RISK_ORDER.indexOf(to) > RISK_ORDER.indexOf(from)
}

// ==========================================
// Proactive monitoring
// ==========================================

export type CompanionAlert = {
  signal: RiskSignal
  recommendation: Recommendation
  spoken: string
}

/**
 * Signals that have appeared since the last assessment, paired with the
 * recommendation each one produced.
 *
 * This is what makes the companion proactive rather than a panel you have to
 * remember to read: it fires on the *transition* into a condition, so a risk
 * that stays true does not nag, and one that clears and returns speaks again.
 */
export function newAlerts(
  assessment: RiskAssessment,
  previouslyActive: Set<RiskSignalId>,
): CompanionAlert[] {
  const out: CompanionAlert[] = []

  for (const signal of assessment.reasoning) {
    if (previouslyActive.has(signal.id)) continue

    const recommendation = assessment.recommendations.find(
      (r) => r.because === signal.id && r.spoken,
    )
    if (!recommendation?.spoken) continue

    out.push({ signal, recommendation, spoken: recommendation.spoken })
  }

  // Heaviest signal first, so the most serious thing is said first when
  // several appear together.
  return out.sort((a, b) => b.signal.weight - a.signal.weight)
}

export function activeSignals(assessment: RiskAssessment): Set<RiskSignalId> {
  return new Set(assessment.reasoning.map((signal) => signal.id))
}
