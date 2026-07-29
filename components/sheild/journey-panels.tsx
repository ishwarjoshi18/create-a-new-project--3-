// Shared journey surfaces: route cards, nearby services, and the
// Google-Maps-style bottom sheet used on the live journey screen.

import { useState } from "react"
import {
  ChevronUp,
  Route as RouteIcon,
  Clock,
  ShieldCheck,
  Sparkles,
  Building2,
  Cross,
  Zap,
  Fuel,
  TrainFront,
  Navigation2,
} from "lucide-react"

import { formatDistance } from "@/lib/geo"
import { cn } from "@/lib/utils"
import type { NearbyPlace, RouteOption } from "@/lib/types"
import { MARKER_STYLE, NEARBY_LABEL, type NearbyKind } from "./map-view"

// ==========================================
// Risk tone
// ==========================================

export function riskTone(risk?: string) {
  if (risk === "Low")
    return {
      text: "text-emerald-300",
      bg: "bg-emerald-500/10",
      ring: "ring-emerald-500/40",
    }
  if (risk === "Medium")
    return {
      text: "text-amber-300",
      bg: "bg-amber-400/10",
      ring: "ring-amber-400/40",
    }
  if (risk === "High")
    return {
      text: "text-rose-300",
      bg: "bg-rose-500/10",
      ring: "ring-rose-500/40",
    }
  return {
    text: "text-secondary",
    bg: "bg-secondary/10",
    ring: "ring-secondary/40",
  }
}

export function RiskBadge({ risk }: { risk?: string }) {
  const tone = riskTone(risk)
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.7rem] font-semibold ring-1",
        tone.bg,
        tone.text,
        tone.ring,
      )}
    >
      <ShieldCheck className="size-3" />
      {risk ?? "Unknown"} risk
    </span>
  )
}

// ==========================================
// Route cards
// ==========================================
//
// alternativeRoutes only exist once a journey has been created, so these are
// shown on the live journey screen. recommendedRoute is the backend's own
// safest-route index.

export function RouteCards({
  routes,
  recommendedIndex,
  selectedIndex,
  onSelect,
}: {
  routes: RouteOption[]
  recommendedIndex: number
  selectedIndex: number
  onSelect: (index: number) => void
}) {
  if (!routes.length) return null

  // Derived from the route's own reported duration. Traffic is not available
  // from the backend, so no traffic claim is made.
  let fastestIndex = 0
  let fastest = Infinity
  routes.forEach((r, i) => {
    const value = r.durationValue ?? Infinity
    if (value > 0 && value < fastest) {
      fastest = value
      fastestIndex = i
    }
  })

  return (
    <div className="space-y-2.5">
      {routes.map((route, i) => {
        const safest = i === recommendedIndex
        const quickest = i === fastestIndex && routes.length > 1
        const active = i === selectedIndex
        const tone = riskTone(route.riskLevel)

        // Per-route safety is only scored when the backend could grade that
        // leg; ungraded routes come back as 0 / "Unknown". Showing "0/100
        // safety" for those would read as "extremely dangerous" rather than
        // "not measured", so they render as unavailable instead.
        const hasRisk = !!route.riskLevel && route.riskLevel !== "Unknown"
        const hasSafety = typeof route.safetyScore === "number" && route.safetyScore > 0

        return (
          <button
            key={`${route.routeIndex}-${i}`}
            type="button"
            onClick={() => onSelect(i)}
            className={cn(
              "w-full rounded-2xl border p-4 text-left transition-all duration-200",
              active
                ? "border-secondary/60 bg-secondary/10 shadow-[0_0_26px_-10px_rgba(192,132,252,0.9)]"
                : "border-border bg-input/25 hover:border-secondary/40 hover:bg-input/40",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold tracking-tight text-foreground">
                Route {i + 1}
              </span>
              {safest && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-2.5 py-0.5 text-[0.65rem] font-semibold text-white">
                  <Sparkles className="size-3" />
                  Safest
                </span>
              )}
              {quickest && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[0.65rem] font-semibold text-sky-200 ring-1 ring-sky-400/40">
                  <Zap className="size-3" />
                  Fastest
                </span>
              )}
              {active && !safest && (
                <span className="rounded-full bg-secondary/20 px-2.5 py-0.5 text-[0.65rem] font-semibold text-secondary">
                  Selected
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <Metric
                icon={<RouteIcon className="size-3.5" />}
                label="Distance"
                value={route.distance || formatDistance(route.distanceValue)}
              />
              <Metric
                icon={<Clock className="size-3.5" />}
                label="ETA"
                value={route.duration || "—"}
              />
              <Metric
                icon={<ShieldCheck className="size-3.5" />}
                label="Safety"
                value={hasSafety ? `${route.safetyScore}/100` : "—"}
                valueClass={hasSafety ? tone.text : undefined}
              />
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              {hasRisk ? (
                <RiskBadge risk={route.riskLevel} />
              ) : (
                <span className="text-[0.7rem] text-muted-foreground">
                  Risk not scored for this route
                </span>
              )}
              <span className="text-[0.7rem] text-muted-foreground">
                {recommendation(route, safest)}
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}

// Derived from the route's own safety score and risk level — no invented text.
function recommendation(route: RouteOption, safest: boolean) {
  if (safest) return "AI recommends this route"
  if (route.riskLevel === "High") return "Higher risk — use with caution"
  if (route.riskLevel === "Medium") return "Moderate risk — stay alert"
  if (route.riskLevel === "Low") return "Safe alternative"
  return "Alternative route"
}

function Metric({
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
      <span className="flex items-center gap-1 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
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

// ==========================================
// Nearby services
// ==========================================

const NEARBY_ICON: Record<NearbyKind, React.ReactNode> = {
  police: <Building2 className="size-4" />,
  hospital: <Cross className="size-4" />,
  petrol: <Fuel className="size-4" />,
  metro: <TrainFront className="size-4" />,
}

export type NearbyGroup = { kind: NearbyKind; places: NearbyPlace[] }

export function NearbyServices({
  groups,
  highlight,
}: {
  groups: NearbyGroup[]
  highlight?: NearbyKind[]
}) {
  const [active, setActive] = useState<NearbyKind | "all">("all")

  const available = groups.filter((g) => g.places.length > 0)

  if (!available.length) {
    return (
      <p className="rounded-xl border border-border bg-input/25 p-3 text-xs text-muted-foreground">
        No nearby safety points were returned for this route.
      </p>
    )
  }

  const shown =
    active === "all" ? available : available.filter((g) => g.kind === active)

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        <Chip active={active === "all"} onClick={() => setActive("all")}>
          All
        </Chip>
        {available.map((g) => (
          <Chip
            key={g.kind}
            active={active === g.kind}
            onClick={() => setActive(g.kind)}
            color={MARKER_STYLE[g.kind].color}
          >
            {NEARBY_LABEL[g.kind]} · {g.places.length}
          </Chip>
        ))}
      </div>

      <div className="mt-3 space-y-2">
        {shown.map((group) =>
          group.places.slice(0, 6).map((place, i) => {
            const urgent = highlight?.includes(group.kind) && i === 0
            return (
              <div
                key={`${group.kind}-${i}-${place.name}`}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-3",
                  urgent
                    ? "border-rose-500/50 bg-rose-500/10"
                    : "border-border bg-input/25",
                )}
              >
                <span
                  className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg"
                  style={{
                    background: `${MARKER_STYLE[group.kind].color}22`,
                    color: MARKER_STYLE[group.kind].color,
                  }}
                >
                  {NEARBY_ICON[group.kind]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                    <span className="truncate">{place.name}</span>
                    {urgent && (
                      <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide text-rose-200">
                        Nearest
                      </span>
                    )}
                  </p>
                  {place.address && (
                    <p className="truncate text-xs text-muted-foreground">
                      {place.address}
                    </p>
                  )}
                </div>
                {place.latitude != null && place.longitude != null && (
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-lg border border-secondary/40 p-1.5 text-secondary transition-colors hover:bg-secondary/15"
                    aria-label={`Directions to ${place.name}`}
                  >
                    <Navigation2 className="size-3.5" />
                  </a>
                )}
              </div>
            )
          }),
        )}
      </div>
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
  color,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  color?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
        active
          ? "border-secondary/60 bg-secondary/15 text-secondary"
          : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
      )}
    >
      {color && (
        <span
          className="size-2 rounded-full"
          style={{ background: color }}
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  )
}

// ==========================================
// Bottom sheet
// ==========================================
//
// Behaves like the Google Maps sheet below lg: a collapsed summary row that
// expands over the map. At lg and above it stops being an overlay and becomes
// a normal side panel, so the same markup serves every breakpoint.

export function BottomSheet({
  summary,
  children,
  emergency = false,
}: {
  summary: React.ReactNode
  children: React.ReactNode
  emergency?: boolean
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 lg:pointer-events-auto lg:static lg:z-auto">
      <div
        className={cn(
          "pointer-events-auto mx-auto w-full max-w-3xl overflow-hidden rounded-t-3xl border-x border-t backdrop-blur-2xl lg:max-w-none lg:rounded-2xl lg:border",
          emergency
            ? "border-rose-500/40 bg-[#1a0f1f]/95"
            : "border-border bg-[#0d1230]/95",
        )}
      >
        {/* Grab handle — mobile only */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse details" : "Expand details"}
          className="flex w-full flex-col items-center gap-2 px-4 pt-2.5 lg:hidden"
        >
          <span className="h-1 w-10 rounded-full bg-muted-foreground/40" />
        </button>

        {/* Collapsed summary */}
        <div className="px-4 pb-3 pt-2 lg:pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">{summary}</div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? "Collapse details" : "Expand details"}
              className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:text-foreground lg:hidden"
            >
              <ChevronUp
                className={cn(
                  "size-4 transition-transform duration-300",
                  expanded && "rotate-180",
                )}
              />
            </button>
          </div>
        </div>

        {/* Expanded body */}
        <div
          className={cn(
            "overflow-y-auto overscroll-contain px-4 pb-5 transition-[max-height,opacity] duration-300 ease-out lg:max-h-none lg:opacity-100",
            expanded ? "max-h-[65vh] opacity-100" : "max-h-0 opacity-0 lg:opacity-100",
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

// Compact metric row used as the sheet's collapsed summary.
export function SheetSummary({
  items,
}: {
  items: { icon: React.ReactNode; label: string; value: string; tone?: string }[]
}) {
  return (
    <div className="flex items-center gap-4 overflow-x-auto">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 shrink-0">
          <span className="flex items-center gap-1 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
            <span className="text-secondary">{item.icon}</span>
            {item.label}
          </span>
          <span
            className={cn(
              "mt-0.5 block truncate text-sm font-semibold text-foreground",
              item.tone,
            )}
          >
            {item.value}
          </span>
        </div>
      ))}
    </div>
  )
}
