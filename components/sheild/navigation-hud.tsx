// Navigation HUD.
//
// The chrome that turns a map into a navigation screen: the maneuver banner
// driven by real Directions steps, a compass, a live traffic reading, the full
// route overview and the arrival moment.
//
// navigation-ui.tsx keeps the geometry-derived banner and control cluster and
// is untouched — it is still what renders when a journey has no step data
// (recorded before this build, or created while Maps billing was off).

import { memo, useEffect, useMemo, useState } from "react"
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
