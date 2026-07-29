// Google-Maps-style route selection.
//
// Three surfaces over the same scored routes: a horizontally scrollable card
// list, a full comparison sheet, and the preview panel that commits the choice.
//
// Two columns the design asks for — crime risk and street lighting — are
// rendered as explicitly unavailable rather than filled in. SHEild integrates
// no crime dataset, and lighting is not published by the maps provider; a
// number in either column would be invented, and an invented safety figure is
// worse than an absent one.

import { memo, useEffect, useMemo, useRef } from "react"
import {
  ShieldCheck,
  Clock,
  Route as RouteIcon,
  Building2,
  Cross,
  CloudSun,
  TrafficCone,
  Sparkles,
  Check,
  X,
  ArrowRight,
  ArrowLeft,
  Columns3,
  Info,
  MinusCircle,
  Flag,
  MapPin,
} from "lucide-react"

import {
  ROUTE_KIND_CLASS,
  ROUTE_KIND_LABEL,
  UNTRACKED,
  type ScoredRoute,
} from "@/lib/route-intel"
import { useFocusTrap, useScrollLock } from "@/lib/focus"
import { cn } from "@/lib/utils"
import type { JourneyRiskAnalysis } from "@/lib/types"

// ==========================================
// Shared bits
// ==========================================

const RISK_TEXT: Record<string, string> = {
  Low: "text-emerald-300",
  Medium: "text-amber-300",
  High: "text-rose-300",
}

function weatherText(analysis: JourneyRiskAnalysis | null): string {
  if (!analysis?.weather) return "Unavailable"
  const { description, temperatureC } = analysis.weather
  return temperatureC != null
    ? `${description} · ${Math.round(temperatureC)}°C`
    : description
}

/** A metric with no data behind it. Says why, instead of showing a blank. */
function Untracked({ reason }: { reason: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 text-muted-foreground"
      title={reason}
    >
      <MinusCircle className="size-3 shrink-0" aria-hidden="true" />
      Not tracked
    </span>
  )
}

// ==========================================
// Route card
// ==========================================

export const RouteCard = memo(function RouteCard({
  route,
  selected,
  analysis,
  onSelect,
}: {
  route: ScoredRoute
  selected: boolean
  analysis: JourneyRiskAnalysis | null
  onSelect: () => void
}) {
  const tone = ROUTE_KIND_CLASS[route.kind]

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${ROUTE_KIND_LABEL[route.kind]} route via ${route.name}, ${route.etaText}, ${route.distanceText}, safety ${route.safetyScore} out of 100`}
      className={cn(
        "flex w-[17.5rem] shrink-0 snap-start flex-col rounded-2xl border p-4 text-left",
        // transform/opacity only — cheap to animate, so the list stays smooth
        // while the map redraws behind it.
        "transition-[transform,box-shadow,border-color] duration-300 ease-out",
        "motion-reduce:transition-none",
        selected
          ? cn(tone.border, tone.bg, "-translate-y-1 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)]")
          : "border-border bg-input/25 hover:-translate-y-0.5 hover:border-secondary/40",
      )}
      style={
        selected
          ? { boxShadow: `0 18px 40px -20px ${route.color}, 0 0 0 1px ${route.color}55` }
          : undefined
      }
    >
      {/* Badge + colour key, matching the polyline exactly */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ring-1",
            tone.bg,
            tone.text,
            tone.ring,
          )}
        >
          <span
            aria-hidden="true"
            className="size-2 rounded-full"
            style={{ background: route.color }}
          />
          {ROUTE_KIND_LABEL[route.kind]}
        </span>

        {selected && (
          <span
            className="flex size-5 items-center justify-center rounded-full"
            style={{ background: route.color }}
          >
            <Check className="size-3 text-[#0b1026]" strokeWidth={3} />
          </span>
        )}
      </div>

      <p className="mt-2.5 truncate text-sm font-semibold tracking-tight text-foreground">
        via {route.name}
      </p>

      {/* Headline numbers */}
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-xl font-semibold tracking-tight text-foreground">
          {route.etaText}
        </span>
        <span className="text-xs text-muted-foreground">{route.distanceText}</span>
      </div>

      {/* Safety */}
      <div className="mt-2.5">
        <div className="flex items-center justify-between text-[0.65rem]">
          <span className="flex items-center gap-1 text-muted-foreground">
            <ShieldCheck className="size-3 text-secondary" />
            Safety coverage
          </span>
          <span className={cn("font-semibold", RISK_TEXT[route.riskLevel])}>
            {route.safetyScore}/100 · {route.riskLevel}
          </span>
        </div>
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted/40">
          <div
            className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${Math.max(3, route.safetyScore)}%`, background: route.color }}
          />
        </div>
      </div>

      {/* Facts */}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[0.68rem]">
        <Fact icon={<Building2 className="size-3" />} label="Police" value={`${route.police.length}`} />
        <Fact icon={<Cross className="size-3" />} label="Hospitals" value={`${route.hospitals.length}`} />
        <Fact
          icon={<TrafficCone className="size-3" />}
          label="Traffic"
          value={route.traffic.reported ? route.traffic.label.replace(" traffic", "") : "—"}
        />
        <Fact
          icon={<CloudSun className="size-3" />}
          label="Weather"
          value={weatherText(analysis)}
        />
      </dl>

      {/* Fields with no data behind them, named rather than left blank. */}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[0.62rem]">
        <span className="text-muted-foreground">
          {UNTRACKED.crime.label}: <Untracked reason={UNTRACKED.crime.reason} />
        </span>
      </div>

      {/* Why this route? */}
      {(route.pros.length > 0 || route.cons.length > 0) && (
        <div className="mt-3 border-t border-white/[0.07] pt-2.5">
          <p className="flex items-center gap-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.12em] text-secondary">
            <Sparkles className="size-3" />
            Why this route?
          </p>
          <ul className="mt-1.5 space-y-1">
            {route.pros.slice(0, 4).map((reason) => (
              <li key={reason} className="flex items-start gap-1.5 text-[0.68rem] leading-snug text-muted-foreground">
                <Check className="mt-0.5 size-3 shrink-0 text-emerald-400" strokeWidth={3} />
                {reason}
              </li>
            ))}
            {route.cons.slice(0, 2).map((reason) => (
              <li key={reason} className="flex items-start gap-1.5 text-[0.68rem] leading-snug text-muted-foreground">
                <X className="mt-0.5 size-3 shrink-0 text-amber-400" strokeWidth={3} />
                {reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </button>
  )
})

function Fact({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </dt>
      <dd className="truncate font-medium text-foreground">{value}</dd>
    </div>
  )
}

// ==========================================
// Card rail
// ==========================================

export function RouteCardRail({
  routes,
  selectedIndex,
  analysis,
  onSelect,
}: {
  routes: ScoredRoute[]
  selectedIndex: number
  analysis: JourneyRiskAnalysis | null
  onSelect: (index: number) => void
}) {
  const railRef = useRef<HTMLDivElement | null>(null)

  // Selecting from the map should bring that card into view.
  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    const card = rail.querySelector<HTMLElement>(`[data-route="${selectedIndex}"]`)
    card?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" })
  }, [selectedIndex])

  return (
    <div
      ref={railRef}
      role="listbox"
      aria-label="Available routes"
      className="flex w-full min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]"
    >
      {routes.map((route) => (
        <div key={route.index} data-route={route.index} role="option" aria-selected={route.index === selectedIndex}>
          <RouteCard
            route={route}
            selected={route.index === selectedIndex}
            analysis={analysis}
            onSelect={() => onSelect(route.index)}
          />
        </div>
      ))}
    </div>
  )
}

// ==========================================
// Comparison sheet
// ==========================================

export function RouteComparisonSheet({
  routes,
  selectedIndex,
  analysis,
  onSelect,
  onClose,
}: {
  routes: ScoredRoute[]
  selectedIndex: number
  analysis: JourneyRiskAnalysis | null
  onSelect: (index: number) => void
  onClose: () => void
}) {
  const panelRef = useFocusTrap<HTMLDivElement>(true)
  useScrollLock(true)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  const best = useMemo(
    () => ({
      eta: Math.min(...routes.map((r) => r.etaSeconds || Infinity)),
      distance: Math.min(...routes.map((r) => r.distanceMeters || Infinity)),
      safety: Math.max(...routes.map((r) => r.safetyScore)),
      police: Math.max(...routes.map((r) => r.police.length)),
      hospitals: Math.max(...routes.map((r) => r.hospitals.length)),
      delay: Math.min(...routes.map((r) => r.traffic.delaySeconds)),
    }),
    [routes],
  )

  const weather = weatherText(analysis)

  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close comparison"
        onClick={onClose}
        className="absolute inset-0 bg-background/75 backdrop-blur-sm"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Compare routes"
        tabIndex={-1}
        className="relative flex max-h-[88vh] w-full max-w-3xl animate-pop-in flex-col overflow-hidden rounded-t-3xl border border-border bg-[#0d1230]/97 backdrop-blur-2xl sm:rounded-3xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight">Compare routes</h2>
            <p className="text-xs text-muted-foreground">
              {routes.length} routes · best value in each row is highlighted
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="shrink-0 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-auto overscroll-contain">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <caption className="sr-only">
              Comparison of {routes.length} routes across distance, time, safety
              coverage, traffic, crime, weather, lighting, police and hospitals
            </caption>
            <thead className="sticky top-0 z-10 bg-[#0d1230]">
              <tr>
                <th scope="col" className="px-4 py-3 text-left text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
                  Metric
                </th>
                {routes.map((route) => (
                  <th key={route.index} scope="col" className="px-3 py-3 text-left">
                    <button
                      type="button"
                      onClick={() => onSelect(route.index)}
                      className={cn(
                        "w-full rounded-lg px-2 py-1.5 text-left transition-colors",
                        route.index === selectedIndex
                          ? "bg-white/[0.07]"
                          : "hover:bg-white/[0.04]",
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ background: route.color }}
                        />
                        <span className="truncate text-xs font-semibold text-foreground">
                          {route.name}
                        </span>
                      </span>
                      <span className={cn("mt-0.5 block text-[0.62rem]", ROUTE_KIND_CLASS[route.kind].text)}>
                        {ROUTE_KIND_LABEL[route.kind]}
                      </span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-border/40">
              <Row label="Distance" icon={<RouteIcon className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: r.distanceText,
                  best: r.distanceMeters === best.distance,
                }))} />

              <Row label="ETA" icon={<Clock className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: r.etaText,
                  best: r.etaSeconds === best.eta,
                }))} />

              <Row label="Safety coverage" icon={<ShieldCheck className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: (
                    <span className={RISK_TEXT[r.riskLevel]}>
                      {r.safetyScore}/100 · {r.riskLevel}
                    </span>
                  ),
                  best: r.safetyScore === best.safety,
                }))} />

              <Row label="Traffic" icon={<TrafficCone className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: r.traffic.reported ? r.traffic.label : "Not reported",
                  best: r.traffic.reported && r.traffic.delaySeconds === best.delay,
                }))} />

              {/* No crime dataset exists in SHEild. */}
              <Row label="Crime risk" icon={<Info className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: <Untracked reason={UNTRACKED.crime.reason} />,
                }))} />

              <Row label="Weather" icon={<CloudSun className="size-3.5" />}
                note="Area-wide — the forecast does not vary between these routes"
                cells={routes.map((r) => ({ key: r.index, node: weather }))} />

              {/* Not published by the maps provider. */}
              <Row label="Lighting" icon={<Info className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: <Untracked reason={UNTRACKED.lighting.reason} />,
                }))} />

              <Row label="Police" icon={<Building2 className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: `${r.police.length} within 800 m`,
                  best: r.police.length === best.police && best.police > 0,
                }))} />

              <Row label="Hospital" icon={<Cross className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node: `${r.hospitals.length} within 800 m`,
                  best: r.hospitals.length === best.hospitals && best.hospitals > 0,
                }))} />

              <Row label="Recommended" icon={<Sparkles className="size-3.5" />}
                cells={routes.map((r) => ({
                  key: r.index,
                  node:
                    r.kind === "recommended" ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#C084FC]">
                        <Check className="size-3.5" strokeWidth={3} />
                        Yes
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    ),
                }))} />
            </tbody>
          </table>
        </div>

        <footer className="border-t border-border/60 px-5 py-3">
          <p className="flex items-start gap-2 text-[0.66rem] leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-secondary" />
            Safety coverage counts the police stations, hospitals, metro
            stations and petrol pumps SHEild found within 800 m of each route,
            weighted the same way the backend scores a journey. Crime and
            lighting are shown as not tracked because SHEild holds no data for
            them — a number there would be invented.
          </p>
        </footer>
      </div>
    </div>
  )
}

function Row({
  label,
  icon,
  note,
  cells,
}: {
  label: string
  icon: React.ReactNode
  note?: string
  cells: { key: number; node: React.ReactNode; best?: boolean }[]
}) {
  return (
    <tr>
      <th scope="row" className="px-4 py-2.5 text-left align-top">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span className="text-secondary">{icon}</span>
          {label}
        </span>
        {note && (
          <span className="mt-0.5 block max-w-[10rem] text-[0.6rem] leading-snug text-muted-foreground/70">
            {note}
          </span>
        )}
      </th>
      {cells.map((cell) => (
        <td
          key={cell.key}
          className={cn(
            "px-3 py-2.5 align-top text-xs",
            cell.best ? "font-semibold text-foreground" : "text-muted-foreground",
          )}
        >
          <span className="flex items-center gap-1.5">
            {cell.best && (
              <Check className="size-3 shrink-0 text-emerald-400" strokeWidth={3} aria-label="Best" />
            )}
            {cell.node}
          </span>
        </td>
      ))}
    </tr>
  )
}

// ==========================================
// Preview panel
// ==========================================

export function RoutePreview({
  route,
  destination,
  origin,
  analysis,
  routeCount,
  onCompare,
  onStart,
  onBack,
  starting,
}: {
  route: ScoredRoute | null
  destination: string
  origin: string
  analysis: JourneyRiskAnalysis | null
  routeCount: number
  onCompare: () => void
  onStart: () => void
  onBack: () => void
  starting: boolean
}) {
  if (!route) return null

  const tone = ROUTE_KIND_CLASS[route.kind]

  return (
    <div className="rounded-2xl glass p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
            Destination
          </p>
          <p className="truncate text-base font-semibold tracking-tight text-foreground">
            {destination}
          </p>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[0.7rem] text-muted-foreground">
            <MapPin className="size-3 shrink-0 text-secondary" />
            from {origin}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ring-1",
            tone.bg,
            tone.text,
            tone.ring,
          )}
        >
          {ROUTE_KIND_LABEL[route.kind]}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Tile icon={<RouteIcon className="size-3.5" />} label="Distance" value={route.distanceText} />
        <Tile icon={<Clock className="size-3.5" />} label="ETA" value={route.etaText} />
        <Tile
          icon={<ShieldCheck className="size-3.5" />}
          label="Safety score"
          value={`${route.safetyScore}/100`}
          valueClass={RISK_TEXT[route.riskLevel]}
        />
        <Tile
          icon={<Sparkles className="size-3.5" />}
          label="Risk"
          value={route.riskLevel}
          valueClass={RISK_TEXT[route.riskLevel]}
        />
        <Tile
          icon={<CloudSun className="size-3.5" />}
          label="Weather"
          value={weatherText(analysis)}
        />
        <Tile
          icon={<TrafficCone className="size-3.5" />}
          label="Traffic"
          value={route.traffic.reported ? route.traffic.label : "Not reported"}
        />
      </div>

      <div className="mt-4 space-y-2.5">
        <button
          type="button"
          onClick={onCompare}
          disabled={routeCount < 2}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Columns3 className="size-4 text-secondary" />
          {routeCount < 2 ? "Only one route available" : `Compare ${routeCount} routes`}
        </button>

        <button
          type="button"
          onClick={onStart}
          disabled={starting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3.5 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform duration-300 hover:scale-[1.02] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          {starting ? (
            <>
              <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
              Opening live tracking…
            </>
          ) : (
            <>
              <Flag className="size-4" />
              Start with this route
              <ArrowRight className="size-4" />
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onBack}
          disabled={starting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60"
        >
          <ArrowLeft className="size-3.5" />
          Back to route list
        </button>
      </div>
    </div>
  )
}

function Tile({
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
    <div className="rounded-xl border border-border bg-input/25 p-3">
      <span className="flex items-center gap-1.5 text-[0.62rem] uppercase tracking-wide text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      <span
        className={cn(
          "mt-1 block truncate text-sm font-semibold text-foreground",
          valueClass,
        )}
      >
        {value}
      </span>
    </div>
  )
}
