// Personal Safety Analytics (Module 6).
//
// The cards the existing weekly/monthly analytics could not answer: average
// safety score, guardian responsiveness, longest journey and most frequent
// destination. Written as a self-contained panel with its own fetch so the
// existing Analytics page needs a single line to adopt it, and so a failure
// here degrades to a message instead of blanking the page around it.
//
// Charts are hand-drawn SVG rather than a charting library. The two shapes
// needed — a stacked bar trend and a horizontal share bar — are a few lines of
// path maths each, against 40–120 kB for a library. Module 8 asks not to grow
// the bundle unnecessarily, and this is exactly that case.

import { useMemo } from "react"
import {
  Activity,
  Award,
  CheckCircle2,
  Gauge,
  MapPin,
  Repeat,
  Route as RouteIcon,
  Ruler,
  Siren,
  TrendingUp,
  Users,
} from "lucide-react"

import { api } from "@/lib/api"
import { useAsync } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import { cn } from "@/lib/utils"
import type { SafetyAnalytics } from "@/lib/types"

import { CardSkeleton, ErrorState } from "./states"

export function SafetyAnalyticsPanel({
  enabled = true,
  className,
}: {
  enabled?: boolean
  className?: string
}) {
  const { data, loading, error, reload } = useAsync<SafetyAnalytics>(
    () => api.getSafetyAnalytics().then((r) => r.analytics),
    { enabled },
  )

  if (loading && !data) {
    return (
      <div className={cn("space-y-4", className)}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <CardSkeleton key={i} className="h-24" />
          ))}
        </div>
        <CardSkeleton className="h-56" />
      </div>
    )
  }

  if (error) {
    return (
      <div className={className}>
        <ErrorState message={error} onRetry={reload} />
      </div>
    )
  }

  if (!data) return null

  const { cards } = data

  return (
    <div className={cn("space-y-4", className)}>
      {/* ============ Cards ============ */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card
          icon={<RouteIcon className="size-4 text-secondary" />}
          label="Total journeys"
          value={String(cards.totalJourneys)}
        />
        <Card
          icon={<CheckCircle2 className="size-4 text-emerald-300" />}
          label="Safe journeys"
          value={String(cards.safeJourneys)}
          note={`${cards.safeJourneyRate}% of all trips`}
        />
        <Card
          icon={<Ruler className="size-4 text-secondary" />}
          label="Total distance"
          value={cards.totalDistanceMeters ? formatDistance(cards.totalDistanceMeters) : "—"}
        />
        <Card
          icon={<Gauge className="size-4 text-secondary" />}
          label="Avg safety score"
          // null, not 0, when no journey in the window carried a route score.
          // Printing "0" would report a data gap as a safety finding.
          value={
            cards.averageSafetyScore != null ? `${cards.averageSafetyScore}/100` : "No data"
          }
          note={
            cards.averageSafetyScore != null
              ? `from ${cards.scoredJourneys} scored ${cards.scoredJourneys === 1 ? "journey" : "journeys"}`
              : "no route scores recorded"
          }
        />
        <Card
          icon={<Siren className="size-4 text-rose-300" />}
          label="SOS triggered"
          value={String(cards.sosTriggered)}
          danger={cards.sosTriggered > 0}
        />
        <Card
          icon={<Users className="size-4 text-secondary" />}
          label="Guardian responses"
          value={String(cards.guardianResponses)}
          note={
            data.guardianActivity.acknowledged > 0
              ? `${data.guardianActivity.acknowledged} SOS acknowledged`
              : undefined
          }
        />
        <Card
          icon={<Activity className="size-4 text-secondary" />}
          label="Completion rate"
          value={`${Math.round(cards.completionRate)}%`}
        />
        <Card
          icon={<Award className="size-4 text-secondary" />}
          label="Time travelled"
          value={
            cards.totalDurationSeconds ? formatDuration(cards.totalDurationSeconds) : "—"
          }
        />
      </section>

      {/* ============ Monthly trend ============ */}
      <section className="rounded-2xl glass p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <TrendingUp className="size-4 text-secondary" />
          Monthly trend
        </h3>
        <TrendBars points={data.monthlyTrend} />
      </section>

      {/* ============ Highlights ============ */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl glass p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            <RouteIcon className="size-4 text-secondary" />
            Longest journey
          </h3>

          {data.longestJourney ? (
            <div className="mt-3">
              <p className="text-2xl font-semibold tracking-tight">
                {formatDistance(data.longestJourney.distanceMeters)}
              </p>
              <p className="mt-1 line-clamp-1 text-sm text-foreground" title={data.longestJourney.to}>
                to {data.longestJourney.to || "an unrecorded destination"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.longestJourney.durationSeconds
                  ? `${formatDuration(data.longestJourney.durationSeconds)} · `
                  : ""}
                {new Date(data.longestJourney.at).toLocaleDateString([], {
                  day: "numeric",
                  month: "short",
                })}
                {data.longestJourney.travelMode ? ` · ${data.longestJourney.travelMode}` : ""}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              No journeys with a recorded distance in this period.
            </p>
          )}
        </div>

        <div className="rounded-2xl glass p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            <Repeat className="size-4 text-secondary" />
            Most frequent destination
          </h3>

          {data.frequentDestination ? (
            <div className="mt-3">
              <p className="text-2xl font-semibold tracking-tight">
                {data.frequentDestination.visits}
                <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                  {data.frequentDestination.visits === 1 ? "visit" : "visits"}
                </span>
              </p>
              <p
                className="mt-1 line-clamp-2 inline-flex items-start gap-1.5 text-sm text-foreground"
                title={data.frequentDestination.address}
              >
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-secondary" />
                {data.frequentDestination.address}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Last visited{" "}
                {new Date(data.frequentDestination.lastVisit).toLocaleDateString([], {
                  day: "numeric",
                  month: "short",
                })}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              No destinations with a recorded address in this period.
            </p>
          )}
        </div>
      </section>

      {/* ============ Guardian activity ============ */}
      <section className="rounded-2xl glass p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <Users className="size-4 text-secondary" />
          Guardian activity
        </h3>

        <div className="mt-3 grid grid-cols-3 gap-4">
          <Mini label="Connected" value={data.guardianActivity.connected} />
          <Mini label="Viewed journey" value={data.guardianActivity.viewed} />
          <Mini
            label="Acknowledged SOS"
            value={data.guardianActivity.acknowledged}
            tone={data.guardianActivity.acknowledged > 0 ? "success" : undefined}
          />
        </div>

        {data.guardianActivity.totalResponses === 0 && (
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            No guardian activity recorded in this period. Guardian activity is tracked
            from the journey timeline, so journeys taken before timelines existed
            won&apos;t appear here.
          </p>
        )}
      </section>
    </div>
  )
}

// ==========================================
// Trend chart
// ==========================================
//
// Stacked bars: safe journeys at the base, the remainder above, emergencies
// marked in red. Drawn in plain SVG — see the note at the top of this file.

function TrendBars({ points }: { points: SafetyAnalytics["monthlyTrend"] }) {
  const max = useMemo(
    () => Math.max(1, ...points.map((p) => p.totalJourneys)),
    [points],
  )

  const total = useMemo(
    () => points.reduce((sum, p) => sum + p.totalJourneys, 0),
    [points],
  )

  if (!points.length || total === 0) {
    return (
      <p className="mt-4 py-6 text-center text-sm text-muted-foreground">
        No journeys in this period yet. Bars appear here as you travel.
      </p>
    )
  }

  return (
    <div className="mt-4">
      <div className="flex h-36 items-end gap-[2px]" role="img" aria-label="Journeys per day">
        {points.map((point) => {
          const height = (point.totalJourneys / max) * 100
          const safeShare =
            point.totalJourneys > 0 ? (point.safeJourneys / point.totalJourneys) * 100 : 0

          return (
            <div
              key={point.date}
              className="group relative flex-1"
              style={{ height: "100%" }}
            >
              <div className="flex h-full flex-col justify-end">
                <div
                  className={cn(
                    "w-full rounded-t-sm transition-colors",
                    point.emergencyJourneys > 0 ? "bg-rose-500/60" : "bg-primary/25",
                  )}
                  style={{ height: `${height}%` }}
                >
                  {/* Confirmed-safe portion, filled from the bottom. */}
                  <div
                    className="absolute bottom-0 w-full rounded-t-sm bg-[linear-gradient(180deg,#A855F7,#EC4899)]"
                    style={{ height: `${(height * safeShare) / 100}%` }}
                  />
                </div>
              </div>

              {/* Tooltip. Title attribute rather than a portal: this is a
                  dense 30-bar row and a hover card per bar would be heavier
                  than the chart itself. */}
              <span className="sr-only">
                {point.date}: {point.totalJourneys} journeys, {point.safeJourneys} safe
              </span>
              <div
                aria-hidden="true"
                className="absolute inset-0"
                title={`${point.date} · ${point.totalJourneys} journey${point.totalJourneys === 1 ? "" : "s"} · ${point.safeJourneys} safe${point.emergencyJourneys ? ` · ${point.emergencyJourneys} emergency` : ""}`}
              />
            </div>
          )
        })}
      </div>

      <div className="mt-2 flex items-center justify-between text-[0.65rem] text-muted-foreground">
        <span>{formatDay(points[0]?.date)}</span>
        <span className="flex items-center gap-3">
          <LegendDot className="bg-[linear-gradient(120deg,#A855F7,#EC4899)]" label="Safe" />
          <LegendDot className="bg-primary/25" label="Other" />
          <LegendDot className="bg-rose-500/60" label="Emergency" />
        </span>
        <span>{formatDay(points[points.length - 1]?.date)}</span>
      </div>
    </div>
  )
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("size-2 rounded-sm", className)} />
      {label}
    </span>
  )
}

function formatDay(date?: string) {
  if (!date) return ""
  const parsed = new Date(date)
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toLocaleDateString([], { day: "numeric", month: "short" })
}

// ==========================================
// Primitives
// ==========================================

function Card({
  icon,
  label,
  value,
  note,
  danger,
}: {
  icon: React.ReactNode
  label: string
  value: string
  note?: string
  danger?: boolean
}) {
  return (
    <div
      className={cn(
        "rounded-2xl glass p-4",
        danger && "ring-1 ring-rose-500/30",
      )}
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
        {icon}
      </span>
      <p className="mt-2.5 truncate text-xl font-semibold tracking-tight" title={value}>
        {value}
      </p>
      <p className="text-[0.7rem] text-muted-foreground">{label}</p>
      {note && (
        <p className="mt-0.5 truncate text-[0.62rem] text-muted-foreground/70" title={note}>
          {note}
        </p>
      )}
    </div>
  )
}

function Mini({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone?: "success"
}) {
  return (
    <div>
      <p
        className={cn(
          "text-xl font-semibold tracking-tight",
          tone === "success" && "text-emerald-300",
        )}
      >
        {value}
      </p>
      <p className="text-[0.7rem] text-muted-foreground">{label}</p>
    </div>
  )
}
