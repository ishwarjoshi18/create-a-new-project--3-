// Navigation chrome: the turn banner, the map control cluster and the live
// stats row. Presentational only — all state is computed by lib/navigation.ts
// and owned by the journey screen.

import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  RotateCcw,
  Flag,
  MapPin,
  Plus,
  Minus,
  LocateFixed,
  Navigation2,
  Volume2,
  VolumeX,
  AlertTriangle,
  Gauge,
  Clock,
  Route as RouteIcon,
  ShieldCheck,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { formatDistance, formatDuration } from "@/lib/geo"
import type { Instruction, TurnKind } from "@/lib/navigation"

// ==========================================
// Turn banner
// ==========================================

const TURN_ICON: Record<string, React.ReactNode> = {
  straight: <ArrowUp className="size-7" />,
  "slight-left": <CornerUpLeft className="size-7" />,
  left: <CornerUpLeft className="size-7" />,
  "sharp-left": <CornerUpLeft className="size-7" />,
  "slight-right": <CornerUpRight className="size-7" />,
  right: <CornerUpRight className="size-7" />,
  "sharp-right": <CornerUpRight className="size-7" />,
  uturn: <RotateCcw className="size-7" />,
  destination: <Flag className="size-7" />,
  arrive: <Flag className="size-7" />,
}

export function TurnBanner({
  instruction,
  currentRoad,
  offRoute,
  emergency,
}: {
  instruction: Instruction
  currentRoad?: string | null
  offRoute: boolean
  emergency: boolean
}) {
  if (offRoute) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-amber-400/50 bg-[#241c0d]/95 px-4 py-3 shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] backdrop-blur-2xl">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
          <AlertTriangle className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="text-base font-semibold tracking-tight text-amber-100">
            Off the planned route
          </p>
          <p className="truncate text-xs text-amber-200/80">
            Head back, or pick one of the alternative routes below.
          </p>
        </div>
      </div>
    )
  }

  const arriving = instruction.kind === "arrive" || instruction.kind === "destination"

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl px-4 py-3 shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] ring-1 backdrop-blur-2xl",
        emergency
          ? "bg-[#2a0f18]/95 ring-rose-500/50"
          : arriving
            ? "bg-[#0f2320]/95 ring-emerald-500/40"
            : "bg-[#0d1230]/95 ring-primary/40",
      )}
    >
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
        {TURN_ICON[instruction.kind] ?? <ArrowUp className="size-7" />}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold tracking-tight text-foreground sm:text-lg">
          {instruction.text}
        </p>
        {currentRoad && (
          <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
            <MapPin className="size-3 shrink-0 text-secondary" />
            <span className="truncate">on {currentRoad}</span>
          </p>
        )}
      </div>
    </div>
  )
}

// ==========================================
// Map controls
// ==========================================

export function MapControlCluster({
  onZoomIn,
  onZoomOut,
  onRecenter,
  onFitRoute,
  following,
  heading,
  voiceOn,
  onToggleVoice,
  voiceSupported,
}: {
  onZoomIn: () => void
  onZoomOut: () => void
  onRecenter: () => void
  onFitRoute: () => void
  following: boolean
  heading: number | null
  voiceOn: boolean
  onToggleVoice: () => void
  voiceSupported: boolean
}) {
  return (
    <div className="pointer-events-none absolute right-3 top-3 z-[500] flex flex-col items-end gap-2">
      {voiceSupported && (
        <ControlButton
          onClick={onToggleVoice}
          label={voiceOn ? "Mute voice guidance" : "Unmute voice guidance"}
          active={voiceOn}
        >
          {voiceOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
        </ControlButton>
      )}

      {/* Compass: the needle shows the device heading; tapping frames the
          whole route again. Leaflet renders north-up, so this reports
          direction rather than rotating the map. */}
      <ControlButton onClick={onFitRoute} label="Show whole route">
        <span className="relative flex size-4 items-center justify-center">
          <Navigation2
            className="size-4 transition-transform duration-300"
            style={
              heading != null ? { transform: `rotate(${heading}deg)` } : undefined
            }
          />
        </span>
      </ControlButton>

      <div className="pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-border bg-[#0d1230]/95 backdrop-blur-xl">
        <button
          type="button"
          onClick={onZoomIn}
          aria-label="Zoom in"
          className="flex size-9 items-center justify-center text-foreground transition-colors hover:bg-white/[0.08]"
        >
          <Plus className="size-4" />
        </button>
        <span className="h-px bg-border" aria-hidden="true" />
        <button
          type="button"
          onClick={onZoomOut}
          aria-label="Zoom out"
          className="flex size-9 items-center justify-center text-foreground transition-colors hover:bg-white/[0.08]"
        >
          <Minus className="size-4" />
        </button>
      </div>

      <ControlButton
        onClick={onRecenter}
        label={following ? "Following your location" : "Centre on my location"}
        active={following}
      >
        <LocateFixed className="size-4" />
      </ControlButton>
    </div>
  )
}

function ControlButton({
  onClick,
  label,
  active,
  children,
}: {
  onClick: () => void
  label: string
  active?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "pointer-events-auto flex size-9 items-center justify-center rounded-xl border backdrop-blur-xl transition-colors",
        active
          ? "border-secondary/60 bg-secondary/20 text-secondary"
          : "border-border bg-[#0d1230]/95 text-foreground hover:bg-white/[0.08]",
      )}
    >
      {children}
    </button>
  )
}

// ==========================================
// Live stats
// ==========================================

export function NavStats({
  etaSeconds,
  remainingMeters,
  speedKmh,
  safetyScore,
  tone,
}: {
  etaSeconds: number | null
  remainingMeters: number
  speedKmh: number | null
  safetyScore: number
  tone?: string
}) {
  return (
    <div className="grid grid-cols-4 gap-2">
      <Stat
        icon={<Clock className="size-3.5" />}
        label="ETA"
        value={etaSeconds != null ? formatDuration(etaSeconds) : "—"}
      />
      <Stat
        icon={<RouteIcon className="size-3.5" />}
        label="Left"
        value={formatDistance(remainingMeters)}
      />
      <Stat
        icon={<Gauge className="size-3.5" />}
        label="Speed"
        value={speedKmh != null ? `${speedKmh} km/h` : "—"}
      />
      <Stat
        icon={<ShieldCheck className="size-3.5" />}
        label="Safety"
        value={`${safetyScore}`}
        valueClass={tone}
      />
    </div>
  )
}

function Stat({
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
      <span className="flex items-center gap-1 text-[0.6rem] uppercase tracking-wide text-muted-foreground">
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

export { TURN_ICON }
export type { TurnKind }
