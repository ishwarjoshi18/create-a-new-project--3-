// Journey replay.
//
// Reconstructs a finished journey and plays it back: the route animates, the
// timeline advances with it, and the risk rating is recomputed at each point
// with the same engine that ran live.
//
// What is *recorded* and what is *reconstructed* are kept distinct, because a
// replay that quietly invents detail is worse than no replay. The backend
// stores the route geometry and the journey's timestamps, but not a position
// trail — so departure, SOS, resolution and arrival are real events placed at
// their real times, while the position between them is interpolated along the
// route at the pace the journey's own duration implies. Every reconstructed
// item says so.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Play,
  Pause,
  RotateCcw,
  MapPin,
  Flag,
  Siren,
  CheckCircle2,
  Gauge,
  CornerUpRight,
  Sparkles,
  Clock,
  Route as RouteIcon,
  ShieldCheck,
} from "lucide-react"

import {
  MapView,
  pointMarker,
  type MapMarker,
} from "@/components/sheild/map-view"
import {
  cumulativeDistances,
  detectTurns,
  routeLength,
} from "@/lib/navigation"
import { decodePolyline, type LatLng } from "@/lib/polyline"
import {
  EMPTY_INPUT,
  RISK_TONE,
  assessRisk,
  isNightHour,
  type RiskAssessment,
  type RiskLevel,
} from "@/lib/predictive"
import { formatDistance, formatDuration } from "@/lib/geo"

import { cn } from "@/lib/utils"
import type { Journey } from "@/lib/types"

// Wall-clock length of a 1x replay. Long enough to read the timeline, short
// enough that nobody waits out a two-hour commute.
const REPLAY_MS = 24000
const SPEEDS = [1, 2, 4] as const

// How many points the risk timeline is sampled at.
const RISK_SAMPLES = 48

type ReplayEventKind = "start" | "stop" | "deviation" | "sos" | "resolved" | "arrival"

type ReplayEvent = {
  id: string
  kind: ReplayEventKind
  title: string
  detail?: string
  // 0-1 along the route.
  fraction: number
  // Real timestamp where one was recorded.
  at: number | null
  // False for anything placed by reconstruction rather than read from a field.
  recorded: boolean
}

const EVENT_ICON: Record<ReplayEventKind, React.ReactNode> = {
  start: <MapPin className="size-3.5" />,
  stop: <CornerUpRight className="size-3.5" />,
  deviation: <Gauge className="size-3.5" />,
  sos: <Siren className="size-3.5" />,
  resolved: <ShieldCheck className="size-3.5" />,
  arrival: <Flag className="size-3.5" />,
}

const EVENT_TONE: Record<ReplayEventKind, string> = {
  start: "bg-primary/20 text-secondary ring-primary/50",
  stop: "bg-muted/40 text-muted-foreground ring-border",
  deviation: "bg-amber-400/15 text-amber-300 ring-amber-400/45",
  sos: "bg-rose-500/20 text-rose-300 ring-rose-500/50",
  resolved: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/45",
  arrival: "bg-emerald-500/20 text-emerald-300 ring-emerald-500/50",
}

// ==========================================
// Geometry
// ==========================================

function interpolate(path: LatLng[], cum: number[], target: number): LatLng | null {
  if (path.length === 0) return null
  if (path.length === 1) return path[0]

  const total = cum[cum.length - 1]
  if (total <= 0) return path[0]

  const distance = Math.max(0, Math.min(total, target))

  for (let i = 1; i < path.length; i++) {
    if (cum[i] < distance) continue
    const span = cum[i] - cum[i - 1]
    const ratio = span > 0 ? (distance - cum[i - 1]) / span : 0
    return {
      lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * ratio,
      lng: path[i - 1].lng + (path[i].lng - path[i - 1].lng) * ratio,
    }
  }

  return path[path.length - 1]
}

function toMs(value?: string | null): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

function clockOf(at: number | null): string {
  if (at == null) return "—"
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

// ==========================================
// Replay
// ==========================================

export function JourneyReplay({
  journey,
  className,
  // Reaching this component takes a deliberate "replay this journey" tap, so
  // it starts playing rather than making the user press play twice.
  autoPlay = true,
}: {
  journey: Journey
  className?: string
  autoPlay?: boolean
}) {
  // ---- Route -------------------------------------------------------------

  const path = useMemo(() => {
    const decoded = decodePolyline(journey.polyline ?? "")
    if (decoded.length >= 2) return decoded

    // Journeys recorded while Maps billing was disabled have no polyline;
    // a straight line between the two known points still replays honestly.
    const { startLocation: from, destination: to } = journey
    if (from?.latitude == null || to?.latitude == null) return []
    return [
      { lat: from.latitude, lng: from.longitude },
      { lat: to.latitude, lng: to.longitude },
    ]
  }, [journey])

  const hasRoute = !!journey.polyline && decodePolyline(journey.polyline).length >= 2

  const cum = useMemo(() => (path.length ? cumulativeDistances(path) : []), [path])
  const total = useMemo(() => (path.length >= 2 ? routeLength(path) : 0), [path])

  // ---- Timing ------------------------------------------------------------

  const startedAt = toMs(journey.startedAt)
  const endedAt =
    toMs(journey.endedAt) ??
    toMs(journey.safeArrivalTime) ??
    (startedAt != null && journey.durationSeconds
      ? startedAt + journey.durationSeconds * 1000
      : null)

  const spanMs =
    startedAt != null && endedAt != null && endedAt > startedAt
      ? endedAt - startedAt
      : (journey.durationSeconds || 0) * 1000

  // Where along the route a recorded timestamp falls, assuming steady pace.
  const fractionOfTime = useCallback(
    (at: number | null) => {
      if (at == null || startedAt == null || spanMs <= 0) return null
      return Math.max(0, Math.min(1, (at - startedAt) / spanMs))
    },
    [startedAt, spanMs],
  )

  const timeAtFraction = useCallback(
    (fraction: number) =>
      startedAt != null ? startedAt + fraction * spanMs : null,
    [startedAt, spanMs],
  )

  // ---- Events ------------------------------------------------------------

  const events = useMemo<ReplayEvent[]>(() => {
    const out: ReplayEvent[] = []

    out.push({
      id: "start",
      kind: "start",
      title: "Departed",
      detail: journey.startLocation?.address,
      fraction: 0,
      at: startedAt,
      recorded: true,
    })

    // Junction stops, recovered from the route's own geometry. These are
    // places the route required a stop, not places the traveller was observed
    // stopping — no position trail is stored.
    if (hasRoute && total > 0) {
      const turns = detectTurns(path).filter(
        (turn) =>
          turn.kind === "uturn" ||
          turn.kind === "sharp-left" ||
          turn.kind === "sharp-right",
      )

      // Cap it: a dense city polyline can yield dozens, which buries the
      // events that actually matter.
      for (const turn of turns.slice(0, 4)) {
        const fraction = turn.atMeters / total
        out.push({
          id: `stop-${turn.index}`,
          kind: "stop",
          title: "Major junction",
          detail: "Route required a stop or sharp turn here.",
          fraction,
          at: timeAtFraction(fraction),
          recorded: false,
        })
      }
    }

    const emergencyAt = toMs(journey.emergencyTime)
    if (journey.hadEmergency || emergencyAt != null) {
      const fraction = fractionOfTime(emergencyAt) ?? 0.5
      out.push({
        id: "sos",
        kind: "sos",
        title: "Emergency SOS triggered",
        detail: "Guardians were alerted with the live location.",
        fraction,
        at: emergencyAt,
        recorded: emergencyAt != null,
      })

      const resolvedAt = toMs(journey.emergencyResolvedAt)
      if (resolvedAt != null) {
        out.push({
          id: "resolved",
          kind: "resolved",
          title: "Emergency resolved",
          detail: "The journey continued safely after the alert.",
          fraction: fractionOfTime(resolvedAt) ?? 0.95,
          at: resolvedAt,
          recorded: true,
        })
      }
    }

    const arrivedAt = toMs(journey.safeArrivalTime) ?? toMs(journey.endedAt)
    out.push({
      id: "arrival",
      kind: "arrival",
      title: journey.safeArrivalConfirmed ? "Safe arrival confirmed" : "Journey ended",
      detail: journey.destination?.address,
      fraction: 1,
      at: arrivedAt,
      recorded: arrivedAt != null,
    })

    return out.sort((a, b) => a.fraction - b.fraction)
  }, [journey, path, total, hasRoute, startedAt, fractionOfTime, timeAtFraction])

  // ---- Risk timeline -----------------------------------------------------
  //
  // Re-run through the same engine that rated the journey live, so the replay
  // and the live screen can never disagree. Only signals with a recorded value
  // are supplied; the rest stay null and correctly lower confidence.

  const riskAt = useCallback(
    (fraction: number): RiskAssessment => {
      const at = timeAtFraction(fraction)
      const emergencyEvent = events.find((event) => event.kind === "sos")
      const resolvedEvent = events.find((event) => event.kind === "resolved")

      const inEmergency =
        !!emergencyEvent &&
        fraction >= emergencyEvent.fraction &&
        (!resolvedEvent || fraction < resolvedEvent.fraction)

      return assessRisk(
        {
          ...EMPTY_INPUT,
          journeyActive: fraction < 1,
          emergency: inEmergency,
          hour: at != null ? new Date(at).getHours() : 12,
          baseRiskLevel: journey.riskLevel ?? null,
          safetyScore: journey.safetyScore ?? null,
          remainingMeters: total > 0 ? total * (1 - fraction) : null,
          guardianCount: journey.guardianIds?.length ?? 0,
          // The circle was linked; whether anyone opened the dashboard is not
          // recorded, so acknowledgement is treated as satisfied rather than
          // inventing a failure that may not have happened.
          acknowledgedAt: journey.guardianIds?.length ? (at ?? 0) : null,
          journeyStartedAt: startedAt,
        },
        at ?? Date.now(),
      )
    },
    [events, journey, total, startedAt, timeAtFraction],
  )

  const riskTimeline = useMemo(
    () =>
      Array.from({ length: RISK_SAMPLES }, (_, i) => {
        const fraction = i / (RISK_SAMPLES - 1)
        const assessment = riskAt(fraction)
        return { fraction, level: assessment.level, score: assessment.score }
      }),
    [riskAt],
  )

  // ---- Playback ----------------------------------------------------------

  const [progress, setProgress] = useState(0)
  const [playing, setPlaying] = useState(autoPlay)
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1)
  const frameRef = useRef<number | null>(null)

  useEffect(() => {
    if (!playing) return

    let last = performance.now()

    const step = (now: number) => {
      const delta = now - last
      last = now

      setProgress((current) => {
        const next = current + (delta * speed) / REPLAY_MS
        if (next >= 1) {
          setPlaying(false)
          return 1
        }
        return next
      })

      frameRef.current = requestAnimationFrame(step)
    }

    frameRef.current = requestAnimationFrame(step)

    return () => {
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current)
    }
  }, [playing, speed])

  const restart = () => {
    setProgress(0)
    setPlaying(true)
  }

  const togglePlay = () => {
    if (progress >= 1) {
      restart()
      return
    }
    setPlaying((v) => !v)
  }

  // ---- Derived frame -----------------------------------------------------

  const position = useMemo(
    () => (total > 0 ? interpolate(path, cum, total * progress) : path[0] ?? null),
    [path, cum, total, progress],
  )

  const markers = useMemo(() => {
    const list = [
      pointMarker(journey.startLocation, "start", "Start"),
      pointMarker(journey.destination, "destination", "Destination"),
    ].filter(Boolean) as MapMarker[]

    if (position) {
      list.push({
        id: "replay-position",
        lat: position.lat,
        lng: position.lng,
        kind: "current",
        label: "Replay position",
        sub: clockOf(timeAtFraction(progress)),
      })
    }

    return list
  }, [journey.startLocation, journey.destination, position, progress, timeAtFraction])

  const current = useMemo(() => riskAt(progress), [riskAt, progress])
  const tone = RISK_TONE[current.level]

  const reached = events.filter((event) => event.fraction <= progress + 0.001)
  const currentEvent = reached[reached.length - 1] ?? events[0]

  const elapsed = spanMs > 0 ? Math.round((spanMs * progress) / 1000) : 0

  const nightPortion = useMemo(() => {
    const samples = riskTimeline.filter((sample) => {
      const at = timeAtFraction(sample.fraction)
      return at != null && isNightHour(new Date(at).getHours())
    })
    return samples.length / riskTimeline.length
  }, [riskTimeline, timeAtFraction])

  return (
    <div className={cn("space-y-3", className)}>
      {/* Map */}
      <div className="relative h-56 w-full overflow-hidden rounded-2xl sm:h-64">
        <MapView
          markers={markers}
          polyline={journey.polyline}
          emergency={journey.hadEmergency || journey.status === "Emergency"}
          follow={playing}
          className="h-full w-full"
        />

        {/* Bottom-left: the map's own zoom control owns the top-left corner,
            and the tile attribution owns the bottom-right. */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-xl bg-[#0d1230]/92 px-3 py-2 ring-1 ring-border backdrop-blur-xl">
          <p className="font-mono text-xs font-semibold text-foreground">
            {clockOf(timeAtFraction(progress))}
          </p>
          {/* A journey that is still running has no recorded duration, so
              there is no elapsed time to state — distance along the route is
              the only honest read-out. */}
          <p className="text-[0.62rem] text-muted-foreground">
            {spanMs > 0
              ? `${formatDuration(elapsed)} elapsed`
              : `${formatDistance(total * progress)} in`}
          </p>
        </div>

        <span
          className={cn(
            "pointer-events-none absolute right-3 top-3 z-[500] inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ring-1 backdrop-blur-xl",
            tone.bg,
            tone.text,
            tone.ring,
          )}
        >
          {current.level}
        </span>
      </div>

      {/* Transport */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-border bg-input/25 px-3 py-2.5">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "Pause replay" : "Play replay"}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] text-white shadow-[0_0_20px_-6px_rgba(168,85,247,0.9)] transition-transform hover:scale-105"
        >
          {progress >= 1 ? (
            <RotateCcw className="size-4" />
          ) : playing ? (
            <Pause className="size-4" />
          ) : (
            <Play className="size-4" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => {
              setPlaying(false)
              setProgress(Number(e.target.value) / 1000)
            }}
            aria-label="Replay position"
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted/50 accent-[#EC4899]"
          />
          <div className="mt-1 flex items-center justify-between text-[0.62rem] text-muted-foreground">
            <span>{Math.round(progress * 100)}%</span>
            <span className="truncate pl-2">{currentEvent?.title}</span>
          </div>
        </div>

        <div className="flex shrink-0 gap-1">
          {SPEEDS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setSpeed(option)}
              aria-pressed={speed === option}
              className={cn(
                "rounded-lg px-2 py-1 text-[0.65rem] font-semibold transition-colors",
                speed === option
                  ? "bg-secondary/20 text-secondary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option}×
            </button>
          ))}
        </div>
      </div>

      {/* Risk timeline */}
      <section className="rounded-2xl border border-border bg-input/25 p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Risk timeline
          </h3>
          <span className={cn("text-[0.65rem] font-semibold", tone.text)}>
            {current.level} · {current.score}/100
          </span>
        </div>

        <div className="relative mt-2 flex h-8 gap-px overflow-hidden rounded-lg">
          {riskTimeline.map((sample) => (
            <span
              key={sample.fraction}
              className={cn("flex-1", RISK_TONE[sample.level].bar)}
              style={{ opacity: sample.fraction <= progress ? 1 : 0.28 }}
            />
          ))}
          <span
            aria-hidden="true"
            className="absolute top-0 h-full w-0.5 bg-white/90"
            style={{ left: `${progress * 100}%` }}
          />
        </div>

        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.62rem] text-muted-foreground">
          {(["LOW", "MEDIUM", "HIGH", "CRITICAL"] as RiskLevel[]).map((level) => (
            <span key={level} className="inline-flex items-center gap-1">
              <span className={cn("size-2 rounded-full", RISK_TONE[level].bar)} />
              {level}
            </span>
          ))}
        </div>
      </section>

      {/* AI timeline */}
      <section className="rounded-2xl border border-primary/25 bg-primary/[0.07] p-3.5">
        <h3 className="flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
          <Sparkles className="size-3.5" />
          AI timeline
        </h3>
        <p className="mt-2 text-sm font-medium leading-snug text-foreground">
          {current.headline}
        </p>
        {current.reasoning.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {current.reasoning.slice(0, 3).map((signal) => (
              <li
                key={signal.id}
                className="flex items-start gap-2 text-xs text-muted-foreground"
              >
                <span className="mt-1 size-1 shrink-0 rounded-full bg-secondary" />
                <span>
                  <span className="font-medium text-foreground">{signal.label}</span>
                  {" — "}
                  {signal.detail}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-xs text-muted-foreground">
            No risk signals were active at this point in the journey.
          </p>
        )}
        <p className="mt-2 text-[0.62rem] text-muted-foreground">
          {current.confidence}% confidence · rated from the data recorded for
          this journey
        </p>
      </section>

      {/* Event timeline */}
      <section className="rounded-2xl border border-border bg-input/25 p-3.5">
        <h3 className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Journey timeline
        </h3>

        <ol className="mt-3 space-y-3">
          {events.map((event) => {
            const passed = event.fraction <= progress + 0.001
            return (
              <li
                key={event.id}
                className={cn(
                  "flex gap-3 transition-opacity duration-300",
                  passed ? "opacity-100" : "opacity-40",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ring-1",
                    passed ? EVENT_TONE[event.kind] : "bg-muted/30 text-muted-foreground ring-border",
                  )}
                >
                  {EVENT_ICON[event.kind]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium leading-snug text-foreground">
                    {event.title}
                    <span className="text-[0.68rem] font-normal text-muted-foreground">
                      {clockOf(event.at)}
                    </span>
                    {!event.recorded && (
                      <span className="rounded-full border border-border px-1.5 text-[0.58rem] font-normal uppercase tracking-wide text-muted-foreground">
                        reconstructed
                      </span>
                    )}
                  </p>
                  {event.detail && (
                    <p className="truncate text-xs text-muted-foreground">
                      {event.detail}
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      {/* Summary */}
      <section className="rounded-2xl border border-border bg-input/25 p-3.5">
        <h3 className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Journey summary
        </h3>

        <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Summary
            icon={<RouteIcon className="size-3.5" />}
            label="Distance"
            value={
              journey.distanceMeters
                ? formatDistance(journey.distanceMeters)
                : journey.routeDistance || "—"
            }
          />
          <Summary
            icon={<Clock className="size-3.5" />}
            label="Duration"
            value={
              journey.durationSeconds
                ? formatDuration(journey.durationSeconds)
                : journey.estimatedDuration || "—"
            }
          />
          <Summary
            icon={<ShieldCheck className="size-3.5" />}
            label="Safety score"
            value={journey.safetyScore ? `${journey.safetyScore}/100` : "—"}
          />
          <Summary
            icon={<Siren className="size-3.5" />}
            label="Emergencies"
            value={journey.hadEmergency ? "1" : "0"}
            valueClass={journey.hadEmergency ? "text-rose-300" : undefined}
          />
        </div>

        <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-secondary" />
            {journey.safeArrivalConfirmed
              ? "Arrival was confirmed by the traveller."
              : "This journey ended without a confirmed safe arrival."}
          </li>
          {nightPortion > 0.3 && (
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-secondary" />
              {Math.round(nightPortion * 100)}% of this journey ran between 10 PM
              and 5 AM.
            </li>
          )}
          {!hasRoute && (
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-amber-300" />
              No route geometry was recorded, so the replay follows a straight
              line between the two points.
            </li>
          )}
        </ul>
      </section>
    </div>
  )
}

function Summary({
  icon,
  label,
  value,
  valueClass,
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueClass?: string
}) {
  return (
    <div className="min-w-0">
      <span className="flex items-center gap-1 text-[0.62rem] uppercase tracking-wide text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      <span
        className={cn(
          "mt-0.5 block truncate text-sm font-semibold text-foreground",
          valueClass,
        )}
      >
        {value}
      </span>
    </div>
  )
}
