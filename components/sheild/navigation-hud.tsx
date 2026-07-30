// Navigation HUD.
//
// The chrome that turns a map into a navigation screen: the maneuver banner
// driven by real Directions steps, a compass, a live traffic reading, the full
// route overview and the arrival moment.
//
// navigation-ui.tsx keeps the geometry-derived banner and control cluster and
// is untouched — it is still what renders when a journey has no step data
// (recorded before this build, or created while Maps billing was off).

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  RotateCcw,
  Flag,
  MapPin,
  Merge,
  Split,
  RefreshCw,
  Navigation,
  Clock,
  Gauge,
  TrafficCone,
  CheckCircle2,
  X,
  ListOrdered,
  ChevronRight,
} from "lucide-react"

import {
  maneuverPhrase,
  toManeuver,
  type ManeuverKind,
  type StepInstruction,
  type TrafficReading,
} from "@/lib/steps"
import { formatDistance, formatDuration } from "@/lib/geo"
import type { SpeedAdvisory } from "@/lib/navigation"
import type { RerouteStatus } from "@/lib/reroute"
import { cn } from "@/lib/utils"
import type { RouteStep } from "@/lib/types"

// ==========================================
// Maneuver icons
// ==========================================

const ICON: Record<ManeuverKind | "arrive", React.ReactNode> = {
  straight: <ArrowUp className="size-7" />,
  "slight-left": <CornerUpLeft className="size-7" />,
  left: <CornerUpLeft className="size-7" />,
  "sharp-left": <CornerUpLeft className="size-7" />,
  "slight-right": <CornerUpRight className="size-7" />,
  right: <CornerUpRight className="size-7" />,
  "sharp-right": <CornerUpRight className="size-7" />,
  uturn: <RotateCcw className="size-7" />,
  "roundabout-left": <RefreshCw className="size-7 -scale-x-100" />,
  "roundabout-right": <RefreshCw className="size-7" />,
  merge: <Merge className="size-7" />,
  "fork-left": <Split className="size-7 -scale-x-100" />,
  "fork-right": <Split className="size-7" />,
  "ramp-left": <CornerUpLeft className="size-7" />,
  "ramp-right": <CornerUpRight className="size-7" />,
  "keep-left": <Split className="size-7 -scale-x-100" />,
  "keep-right": <Split className="size-7" />,
  destination: <Flag className="size-7" />,
  arrive: <Flag className="size-7" />,
}

// ==========================================
// Maneuver banner
// ==========================================

export const StepBanner = memo(function StepBanner({
  instruction,
  currentRoad,
  emergency,
}: {
  instruction: StepInstruction
  currentRoad?: string | null
  emergency: boolean
}) {
  const arriving = instruction.kind === "arrive"

  return (
    <div
      // Announces itself to a screen reader when the maneuver changes, which is
      // the whole point of a turn banner.
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={cn(
        "rounded-2xl px-4 py-3 shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] ring-1 backdrop-blur-2xl",
        emergency
          ? "bg-[#2a0f18]/95 ring-rose-500/50"
          : arriving
            ? "bg-[#0f2320]/95 ring-emerald-500/40"
            : "bg-[#0d1230]/95 ring-primary/40",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-xl",
            emergency
              ? "bg-rose-500/20 text-rose-300"
              : arriving
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-primary/20 text-secondary",
          )}
        >
          {ICON[instruction.kind] ?? <ArrowUp className="size-7" />}
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold tracking-tight text-foreground sm:text-lg">
            {instruction.text}
          </p>
          {/* Google's own wording: names the road and any landmark, which is
              what makes an instruction followable. */}
          {instruction.detail && (
            <p className="truncate text-xs text-muted-foreground">
              {instruction.detail}
            </p>
          )}
          {!instruction.detail && currentRoad && (
            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              <MapPin className="size-3 shrink-0 text-secondary" />
              <span className="truncate">on {currentRoad}</span>
            </p>
          )}
        </div>
      </div>

      {(instruction.then || instruction.laneHint) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-2">
          {instruction.then && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[0.65rem] text-muted-foreground">
              <ChevronRight className="size-3" />
              then {instruction.then}
            </span>
          )}
          {instruction.laneHint && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-secondary/15 px-2 py-0.5 text-[0.65rem] font-medium text-secondary"
              // The Directions API returns no lane markings or lane counts —
              // only the maneuver. Saying where it points is honest; drawing
              // lane arrows would not be.
              title="Suggested side, derived from the upcoming maneuver. SHEild does not receive lane markings."
            >
              Keep {instruction.laneHint}
            </span>
          )}
        </div>
      )}
    </div>
  )
})

// ==========================================
// Compass
// ==========================================

const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const

export function cardinalOf(heading: number): string {
  return CARDINALS[Math.round(((heading % 360) + 360) % 360 / 45) % 8]
}

/**
 * Reports the device heading. Leaflet renders north-up and does not rotate, so
 * the needle turns rather than the map — showing a rotating map that the tiles
 * do not follow would be worse than showing none.
 */
export const CompassRose = memo(function CompassRose({
  heading,
  onClick,
}: {
  heading: number | null
  onClick?: () => void
}) {
  const known = heading != null && !Number.isNaN(heading)
  const label = known
    ? `Heading ${Math.round(heading)} degrees ${cardinalOf(heading)}`
    : "Heading unavailable on this device"

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={onClick ? `${label}. Show whole route` : label}
      title={label}
      className="pointer-events-auto relative flex size-11 items-center justify-center rounded-full border border-border bg-[#0d1230]/95 backdrop-blur-xl transition-colors hover:bg-white/[0.08]"
    >
      {/* Fixed bezel */}
      <span
        aria-hidden="true"
        className="absolute inset-1 rounded-full border border-white/[0.08]"
      />
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-0.5 -translate-x-1/2 text-[0.5rem] font-bold text-muted-foreground"
      >
        N
      </span>

      {/* Rotating needle */}
      <span
        aria-hidden="true"
        className="flex size-5 items-center justify-center transition-transform duration-300 motion-reduce:transition-none"
        style={known ? { transform: `rotate(${heading}deg)` } : undefined}
      >
        <Navigation
          className={cn(
            "size-4",
            known ? "fill-secondary text-secondary" : "text-muted-foreground",
          )}
        />
      </span>

      <span className="sr-only">{label}</span>
    </button>
  )
})

// ==========================================
// Traffic
// ==========================================

const TRAFFIC_TONE: Record<TrafficReading["level"], string> = {
  clear: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/40",
  light: "bg-lime-500/10 text-lime-300 ring-lime-500/40",
  moderate: "bg-amber-400/10 text-amber-300 ring-amber-400/40",
  heavy: "bg-rose-500/10 text-rose-300 ring-rose-500/45",
}

export function TrafficPill({
  traffic,
  className,
}: {
  traffic: TrafficReading
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ring-1",
        traffic.reported
          ? TRAFFIC_TONE[traffic.level]
          : "bg-muted/30 text-muted-foreground ring-border",
        className,
      )}
      title={
        traffic.reported
          ? `Live from Google Directions: ${Math.round(traffic.delaySeconds / 60)} min slower than free-flow`
          : "Google returned no traffic model for this route"
      }
    >
      <TrafficCone className="size-3" />
      {traffic.label}
    </span>
  )
}

// ==========================================
// Live ETA
// ==========================================

export function EtaStrip({
  etaSeconds,
  arrivalAt,
  remainingMeters,
  speedKmh,
  traffic,
}: {
  etaSeconds: number | null
  arrivalAt: string
  remainingMeters: number
  speedKmh: number | null
  traffic: TrafficReading
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <span className="flex items-baseline gap-1.5">
        <span className="text-xl font-semibold tracking-tight text-foreground">
          {etaSeconds != null ? formatDuration(etaSeconds) : "—"}
        </span>
        <span className="text-xs text-muted-foreground">
          · arrive {arrivalAt}
        </span>
      </span>

      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Navigation className="size-3 text-secondary" />
        {formatDistance(remainingMeters)}
      </span>

      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Gauge className="size-3 text-secondary" />
        {speedKmh != null ? `${speedKmh} km/h` : "—"}
      </span>

      <TrafficPill traffic={traffic} />
    </div>
  )
}

// ==========================================
// Speed
// ==========================================

const SPEED_TONE: Record<SpeedAdvisory["level"], string> = {
  unknown: "text-muted-foreground",
  stopped: "text-muted-foreground",
  normal: "text-emerald-300",
  brisk: "text-amber-300",
  over: "text-rose-300",
}

const SPEED_ARC_STROKE: Record<SpeedAdvisory["level"], string> = {
  unknown: "#64748B",
  stopped: "#64748B",
  normal: "#34D399",
  brisk: "#FBBF24",
  over: "#FB7185",
}

const SPEED_RADIUS = 26
// Three-quarter dial: the gap at the bottom is where the reading sits.
const SPEED_SWEEP = 0.75 * 2 * Math.PI * SPEED_RADIUS
const SPEED_TRACK = 2 * Math.PI * SPEED_RADIUS

/**
 * Live speed as a dial, with the mode's own envelope as the scale.
 *
 * SHEild receives no posted speed limits — Directions does not return them and
 * the Roads API's speedLimits endpoint is Enterprise-only. So the warning is
 * phrased against what the chosen travel mode normally sustains, which is a
 * claim the app can actually stand behind, and it says so on the tooltip.
 */
export const SpeedGauge = memo(function SpeedGauge({
  advisory,
  travelMode,
  className,
}: {
  advisory: SpeedAdvisory
  travelMode?: string | null
  className?: string
}) {
  const offset = SPEED_SWEEP - advisory.fraction * SPEED_SWEEP

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="relative shrink-0">
        <svg
          width="64"
          height="64"
          viewBox="0 0 64 64"
          role="img"
          aria-label={
            advisory.speedKmh == null
              ? "Speed unavailable on this device"
              : `Travelling at ${Math.round(advisory.speedKmh)} kilometres per hour`
          }
          // Rotated so the dial opens at the bottom.
          style={{ transform: "rotate(135deg)" }}
        >
          <circle
            cx="32"
            cy="32"
            r={SPEED_RADIUS}
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            className="stroke-muted/40"
            strokeDasharray={`${SPEED_SWEEP} ${SPEED_TRACK}`}
          />
          <circle
            cx="32"
            cy="32"
            r={SPEED_RADIUS}
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            stroke={SPEED_ARC_STROKE[advisory.level]}
            strokeDasharray={`${SPEED_SWEEP} ${SPEED_TRACK}`}
            strokeDashoffset={offset}
            style={{
              transition: "stroke-dashoffset 500ms cubic-bezier(0.22,1,0.36,1), stroke 300ms",
            }}
          />
        </svg>

        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={cn(
              "font-mono text-base font-semibold leading-none tabular-nums",
              SPEED_TONE[advisory.level],
            )}
          >
            {advisory.speedKmh == null ? "—" : Math.round(advisory.speedKmh)}
          </span>
          <span className="mt-0.5 text-[0.5rem] uppercase tracking-wide text-muted-foreground">
            km/h
          </span>
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-[0.62rem] uppercase tracking-wide text-muted-foreground">
          Speed
          {travelMode && (
            <span
              className="ml-1 normal-case"
              title="SHEild receives no posted speed limits. The dial is scaled to what this travel mode normally sustains."
            >
              · scaled to {travelMode}
            </span>
          )}
        </p>
        <p className={cn("text-sm font-semibold tracking-tight", SPEED_TONE[advisory.level])}>
          {advisory.label}
        </p>

        {advisory.warning && (
          <p
            role="status"
            className="mt-1 flex items-start gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[0.65rem] leading-snug text-rose-200"
          >
            <Gauge className="mt-px size-3 shrink-0" />
            {advisory.warning}
          </p>
        )}
      </div>
    </div>
  )
})

// ==========================================
// Rerouting
// ==========================================

// A reroute status is shown for a few seconds like any other informational
// notification, then fades — the underlying status itself (which route is
// actually being navigated) is untouched and can stay "rerouted" far longer.
const REROUTE_HOLD_MS = 3500
const REROUTE_EXIT_MS = 220

/**
 * The state of automatic rerouting after a deviation.
 *
 * A reroute is client-side only: nothing is written back to the Journey, so the
 * record a guardian is watching is never rewritten. The banner says so, because
 * a traveller following a recalculated line should know the safety score on
 * this screen was measured against the original one.
 */
export function RerouteBanner({
  status,
  error,
  count,
  autoAvailable,
  onReroute,
  onDismiss,
  onActiveChange,
}: {
  status: RerouteStatus
  error: string
  count: number
  autoAvailable: boolean
  onReroute: () => void
  onDismiss: () => void
  // Reports whether this banner currently occupies its slot on screen, so a
  // caller sharing that slot with something else (Live Tracking's own
  // notification queue) knows when it is free again — status itself can stay
  // "rerouted" long after the banner has had its moment on screen.
  onActiveChange?: (active: boolean) => void
}) {
  const [phase, setPhase] = useState<"hidden" | "visible" | "leaving">("hidden")

  // The last non-idle snapshot, so the exit animation still has real content
  // to show instead of nothing while it fades.
  const shownRef = useRef({ status, error, count, autoAvailable })
  if (status !== "idle") shownRef.current = { status, error, count, autoAvailable }

  useEffect(() => {
    if (status === "idle") {
      setPhase((p) => (p === "hidden" ? p : "leaving"))
      return
    }
    // A fresh status — even the same kind occurring again — earns its own
    // few seconds on screen, the same as any other notification.
    setPhase("visible")
    const id = setTimeout(() => setPhase("leaving"), REROUTE_HOLD_MS)
    return () => clearTimeout(id)
  }, [status])

  useEffect(() => {
    if (phase !== "leaving") return
    const id = setTimeout(() => setPhase("hidden"), REROUTE_EXIT_MS)
    return () => clearTimeout(id)
  }, [phase])

  // Layout effect, not a regular one: this needs to reach the parent (which
  // pauses the notification queue) in the same pre-paint pass as the phase
  // change above, or there is a one-frame window where this banner and a
  // queued toast are both on screen.
  useLayoutEffect(() => {
    onActiveChange?.(phase !== "hidden")
  }, [phase, onActiveChange])

  if (phase === "hidden") return null

  const shown = shownRef.current

  const tone =
    shown.status === "rerouted"
      ? "border-emerald-500/45 bg-[#0f2320]/95 text-emerald-200"
      : shown.status === "failed" || shown.status === "unavailable"
        ? "border-rose-500/45 bg-[#2a0f18]/95 text-rose-200"
        : "border-amber-400/50 bg-[#241c0d]/95 text-amber-100"

  const title =
    shown.status === "confirming"
      ? "Checking whether you've really left the route…"
      : shown.status === "rerouting"
        ? "Recalculating your route…"
        : shown.status === "rerouted"
          ? `Rerouted from your current position${shown.count > 1 ? ` (${shown.count} times)` : ""}`
          : shown.status === "unavailable"
            ? "Rerouting unavailable"
            : "Couldn't recalculate the route"

  const detail =
    shown.status === "confirming"
      ? "One stray GPS fix shouldn't change your route, so SHEild waits to be sure."
      : shown.status === "rerouting"
        ? "Asking for directions from where you are now."
        : shown.status === "rerouted"
          ? "Navigation is following the new route. Your journey record and its safety score still refer to the original one."
          : shown.error || "Try again, or head back to the planned route."

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex w-full max-w-sm items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] backdrop-blur-2xl",
        phase === "leaving" ? "animate-slide-fade-out" : "animate-slide-fade-in",
        tone,
      )}
    >
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.08]">
        {shown.status === "rerouting" || shown.status === "confirming" ? (
          <RefreshCw className="size-4 animate-spin" />
        ) : shown.status === "rerouted" ? (
          <Navigation className="size-4" />
        ) : (
          <TrafficCone className="size-4" />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold tracking-tight">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed opacity-85">{detail}</p>

        {!shown.autoAvailable && shown.status !== "rerouting" && (
          <p className="mt-1 text-[0.65rem] leading-relaxed opacity-70">
            Automatic rerouting has reached its limit for this journey. You can
            still ask for one.
          </p>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5">
        {(shown.status === "failed" ||
          shown.status === "confirming" ||
          shown.status === "rerouted") && (
          <button
            type="button"
            onClick={onReroute}
            className="rounded-lg border border-current/40 px-2.5 py-1 text-[0.7rem] font-medium transition-colors hover:bg-white/[0.1]"
          >
            {shown.status === "rerouted" ? "Redo" : "Reroute now"}
          </button>
        )}

        {shown.status === "rerouted" && (
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg px-2.5 py-1 text-[0.7rem] font-medium opacity-75 transition-opacity hover:opacity-100"
          >
            Original
          </button>
        )}
      </div>
    </div>
  )
}

// ==========================================
// Route overview
// ==========================================

/** The full step list, the way a map app's "steps" sheet reads. */
export function RouteOverview({
  steps,
  activeIndex,
  onClose,
}: {
  steps: RouteStep[]
  activeIndex: number
  onClose: () => void
}) {
  return (
    <section
      aria-label="Route steps"
      className="overflow-hidden rounded-2xl border border-border bg-[#0d1230]/97 backdrop-blur-2xl"
    >
      <header className="flex items-center justify-between border-b border-border/60 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
          <ListOrdered className="size-3.5" />
          Route overview · {steps.length} steps
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close route overview"
          className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </header>

      <ol className="max-h-72 overflow-y-auto overscroll-contain">
        {steps.map((step, index) => {
          const kind = toManeuver(step.maneuver)
          const done = index < activeIndex
          const active = index === activeIndex

          return (
            <li
              key={`${index}-${step.instruction.slice(0, 24)}`}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-start gap-3 border-b border-border/40 px-4 py-2.5 last:border-b-0",
                active && "bg-primary/[0.09]",
                done && "opacity-45",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg ring-1",
                  active
                    ? "bg-primary/20 text-secondary ring-primary/50"
                    : "bg-muted/30 text-muted-foreground ring-border",
                )}
              >
                <span className="[&>svg]:size-3.5">{ICON[kind]}</span>
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-xs leading-snug text-foreground">
                  {step.instruction || maneuverPhrase(kind)}
                </p>
                <p className="mt-0.5 text-[0.65rem] text-muted-foreground">
                  {formatDistance(step.distanceMeters)}
                  {step.durationSeconds > 0 &&
                    ` · ${formatDuration(step.durationSeconds)}`}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

// ==========================================
// Arrival
// ==========================================

/**
 * Shown once, when the destination is reached. Dismisses itself so it can
 * never trap someone behind a celebration during an emergency.
 */
export function ArrivalOverlay({
  destination,
  onConfirm,
  onDismiss,
}: {
  destination?: string
  onConfirm: () => void
  onDismiss: () => void
}) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    // Next frame, so the entry transition actually runs.
    const raf = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onDismiss()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onDismiss])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="You have arrived"
      className={cn(
        "fixed inset-0 z-[95] flex items-center justify-center p-5 transition-opacity duration-500 motion-reduce:transition-none",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="absolute inset-0 bg-background/85 backdrop-blur-sm"
      />

      <div
        className={cn(
          "relative w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-[#0d1230]/97 p-7 text-center shadow-[0_30px_80px_-24px_rgba(16,185,129,0.5)] transition-all duration-500 motion-reduce:transition-none",
          visible ? "translate-y-0 scale-100" : "translate-y-4 scale-95",
        )}
      >
        <span className="relative mx-auto flex size-20 items-center justify-center rounded-full bg-emerald-500/15 ring-1 ring-emerald-500/45">
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-ping rounded-full bg-emerald-500/25 motion-reduce:animate-none"
          />
          <CheckCircle2 className="relative size-10 text-emerald-300" />
        </span>

        <h2 className="mt-5 text-2xl font-semibold tracking-tight">
          You&apos;ve arrived
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {destination
            ? `You've reached ${destination}.`
            : "You've reached your destination."}{" "}
          Confirm so your guardians know you&apos;re safe.
        </p>

        <button
          type="button"
          onClick={onConfirm}
          autoFocus
          className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#10B981,#34D399)] px-5 py-3 text-sm font-semibold text-[#04201a] transition-transform hover:scale-[1.02]"
        >
          <CheckCircle2 className="size-4" />
          Confirm safe arrival
        </button>

        <button
          type="button"
          onClick={onDismiss}
          className="mt-2 w-full rounded-xl px-5 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Not yet — keep tracking
        </button>
      </div>
    </div>
  )
}

// ==========================================
// Route cards with traffic
// ==========================================

/** Alternative routes, labelled the way a map app labels them. */
export function RouteChoice({
  label,
  distance,
  duration,
  traffic,
  recommended,
  selected,
  onSelect,
}: {
  label: string
  distance: string
  duration: string
  traffic: TrafficReading
  recommended: boolean
  selected: boolean
  onSelect: () => void
}) {
  const summary = useMemo(() => label || "Alternative route", [label])

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "w-full rounded-xl border px-3.5 py-3 text-left transition-colors",
        selected
          ? "border-secondary/60 bg-secondary/10"
          : "border-border bg-input/25 hover:border-secondary/40",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          via {summary}
        </span>
        {recommended && (
          <span className="shrink-0 rounded-full bg-primary/20 px-2 py-0.5 text-[0.6rem] font-semibold text-secondary">
            Recommended
          </span>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3 text-secondary" />
          {duration}
        </span>
        <span>{distance}</span>
      </div>

      <TrafficPill traffic={traffic} className="mt-2" />
    </button>
  )
}
