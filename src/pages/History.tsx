import { lazy, Suspense, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  History as HistoryIcon,
  MapPin,
  Flag,
  Clock,
  Navigation,
  ShieldCheck,
  Siren,
  CheckCircle2,
  Search,
  X,
  ChevronRight,
  Route as RouteIcon,
  Sparkles,
  Play,
  Calendar,
  ClipboardList,
  Printer,
  Users,
  Gauge,
  OctagonPause,
} from "lucide-react"

import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { Particles } from "@/components/sheild/particles"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { TravelModeIcon, TravelModeBadge } from "@/components/sheild/travel-mode"
import { AiCard } from "@/components/sheild/ai-card"
import { Counter } from "@/components/sheild/counter"
import { MapView, pointMarker, type MapMarker } from "@/components/sheild/map-view"
import { JourneyReplay } from "@/components/sheild/journey-replay"
import { RiskBadge } from "@/components/sheild/journey-panels"
import { Spinner } from "@/components/sheild/states"
import { api } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import { useFocusTrap, useScrollLock } from "@/lib/focus"
import { cn } from "@/lib/utils"
import type { AiJourneySummary, Journey, JourneySummary } from "@/lib/types"

// The printable report is only fetched when someone actually exports one, so
// none of it — nor the SVG chart module it pulls in — reaches this page's
// bundle for the normal case of browsing history.
const JourneyReport = lazy(() =>
  import("@/components/sheild/journey-report").then((m) => ({
    default: m.JourneyReport,
  })),
)

const STATUS_TONE: Record<string, string> = {
  Completed: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/40",
  Emergency: "bg-rose-500/10 text-rose-300 ring-rose-500/40",
  Active: "bg-primary/15 text-secondary ring-primary/40",
  Pending: "bg-muted/40 text-muted-foreground ring-border",
  Cancelled: "bg-muted/40 text-muted-foreground ring-border",
}

type Filter = "all" | "Completed" | "Emergency" | "Active"

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "Completed", label: "Completed" },
  { value: "Emergency", label: "Emergency" },
  { value: "Active", label: "Active" },
]

export default function HistoryPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()

  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [selected, setSelected] = useState<Journey | null>(null)

  const { data, loading, error, reload } = useAsync(async () => {
    if (!user) return null
    return api.getJourneyHistory(user.sheildId)
  }, { enabled: ready && !!user })

  const journeys = useMemo(() => data?.journeys ?? [], [data])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return journeys.filter((j) => {
      if (filter !== "all" && j.status !== filter) return false
      if (!q) return true
      return (
        (j.startLocation?.address ?? "").toLowerCase().includes(q) ||
        (j.destination?.address ?? "").toLowerCase().includes(q) ||
        (j.travelMode ?? "").toLowerCase().includes(q)
      )
    })
  }, [journeys, query, filter])

  // Aggregate stats across everything recorded, not just the filtered view.
  const stats = useMemo(() => {
    const completed = journeys.filter((j) => j.status === "Completed").length
    const emergencies = journeys.filter((j) => j.hadEmergency).length
    const distance = journeys.reduce((sum, j) => sum + (j.distanceMeters || 0), 0)
    return { total: journeys.length, completed, emergencies, distance }
  }, [journeys])

  if (!ready) return <PageLoader />

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[32rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.28),transparent_60%)] blur-3xl" />
      </div>
      <Particles count={10} />

      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-14 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-5xl">
          <header className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
              <HistoryIcon className="size-5 text-secondary" />
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Journey history
              </h1>
              <p className="text-sm text-muted-foreground">
                Every journey SHEild has watched over.
              </p>
            </div>
          </header>

          {loading && !data ? (
            <div className="mt-6 space-y-3">
              <CardSkeleton className="h-20" />
              <CardSkeleton className="h-32" />
              <CardSkeleton className="h-32" />
            </div>
          ) : error ? (
            <div className="mt-6">
              <ErrorState message={error} onRetry={reload} />
            </div>
          ) : journeys.length === 0 ? (
            <div className="mt-6 rounded-2xl glass p-10 text-center">
              <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
                <HistoryIcon className="size-8 text-secondary" />
              </span>
              <h2 className="mt-4 text-lg font-semibold tracking-tight">
                No journeys yet
              </h2>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                Once you complete your first journey it appears here with its
                route, distance and safety details.
              </p>
              <button
                type="button"
                onClick={() => navigate("/start-journey")}
                className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
              >
                <Navigation className="size-4" />
                Start your first journey
              </button>
            </div>
          ) : (
            <>
              {/* Stats */}
              <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile
                  icon={<RouteIcon className="size-4" />}
                  label="Total journeys"
                  value={stats.total}
                />
                <StatTile
                  icon={<CheckCircle2 className="size-4" />}
                  label="Completed"
                  value={stats.completed}
                />
                <StatTile
                  icon={<Siren className="size-4" />}
                  label="Emergencies"
                  value={stats.emergencies}
                  danger={stats.emergencies > 0}
                />
                <div className="rounded-2xl glass p-4">
                  <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <span className="text-secondary">
                      <Navigation className="size-4" />
                    </span>
                    Distance
                  </span>
                  <p className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
                    {stats.distance ? formatDistance(stats.distance) : "—"}
                  </p>
                </div>
              </section>

              <AiCard context="history" className="mt-4" />

              {/* Search + filters */}
              <section className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5 transition-colors focus-within:border-secondary/60">
                  <Search className="size-4 shrink-0 text-secondary" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Search journeys"
                    placeholder="Search by place or travel mode…"
                    className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Clear search"
                      className="shrink-0 rounded-md p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>

                <div className="flex gap-1.5 overflow-x-auto">
                  {FILTERS.map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setFilter(f.value)}
                      className={cn(
                        "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                        filter === f.value
                          ? "border-secondary/60 bg-secondary/15 text-secondary"
                          : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </section>

              <p className="mt-3 text-xs text-muted-foreground">
                Showing {filtered.length} of {journeys.length} journey
                {journeys.length === 1 ? "" : "s"}
              </p>

              {/* Timeline */}
              {filtered.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-border bg-input/20 p-8 text-center">
                  <Search className="mx-auto size-8 text-muted-foreground/50" />
                  <p className="mt-2 text-sm font-medium text-foreground">
                    No journeys match
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Try a different search term or filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("")
                      setFilter("all")
                    }}
                    className="mt-4 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-secondary transition-colors hover:bg-secondary/10"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <ol className="relative mt-4 space-y-3 border-l border-border/60 pl-5">
                  {filtered.map((journey) => (
                    <JourneyCard
                      key={journey._id}
                      journey={journey}
                      onOpen={() => setSelected(journey)}
                    />
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      </main>

      {selected && (
        <JourneyDetail journey={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  )
}

function StatTile({
  icon,
  label,
  value,
  danger,
}: {
  icon: React.ReactNode
  label: string
  value: number
  danger?: boolean
}) {
  return (
    <div className="rounded-2xl glass p-4">
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className={danger ? "text-rose-300" : "text-secondary"}>{icon}</span>
        {label}
      </span>
      <Counter
        value={value}
        className={cn(
          "mt-1.5 block text-2xl font-semibold tracking-tight",
          danger ? "text-rose-300" : "text-foreground",
        )}
      />
    </div>
  )
}

function JourneyCard({
  journey,
  onOpen,
}: {
  journey: Journey
  onOpen: () => void
}) {
  const started = journey.startedAt ? new Date(journey.startedAt) : null
  const tone = STATUS_TONE[journey.status] ?? STATUS_TONE.Pending

  return (
    <li className="relative">
      {/* Timeline node */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute -left-[1.6rem] top-6 size-3 rounded-full ring-4 ring-background",
          journey.hadEmergency ? "bg-rose-400" : "bg-secondary",
        )}
      />

      <button
        type="button"
        onClick={onOpen}
        className="group w-full rounded-2xl glass p-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_28px_-10px_rgba(168,85,247,0.75)] sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-secondary ring-1 ring-primary/40">
              <TravelModeIcon mode={journey.travelMode} className="size-4" />
            </span>
            {started && (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Calendar className="size-3.5" />
                {started.toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
                {" · "}
                {started.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.7rem] font-semibold ring-1",
              tone,
            )}
          >
            {journey.status === "Emergency" ? (
              <Siren className="size-3" />
            ) : journey.status === "Completed" ? (
              <CheckCircle2 className="size-3" />
            ) : (
              <Navigation className="size-3" />
            )}
            {journey.status}
          </span>
        </div>

        <div className="mt-3 space-y-1.5 text-sm">
          <p className="flex items-center gap-2 text-foreground">
            <MapPin className="size-4 shrink-0 text-secondary" />
            <span className="line-clamp-1">
              {journey.startLocation?.address ?? "Unknown start"}
            </span>
          </p>
          <p className="flex items-center gap-2 text-foreground">
            <Flag className="size-4 shrink-0 text-secondary" />
            <span className="line-clamp-1">
              {journey.destination?.address ?? "Unknown destination"}
            </span>
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {journey.distanceMeters > 0 && (
              <span className="inline-flex items-center gap-1">
                <RouteIcon className="size-3.5 text-secondary" />
                {formatDistance(journey.distanceMeters)}
              </span>
            )}
            {journey.durationSeconds > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5 text-secondary" />
                {formatDuration(journey.durationSeconds)}
              </span>
            )}
            {journey.safetyScore > 0 && (
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="size-3.5 text-secondary" />
                {journey.safetyScore}/100
              </span>
            )}
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-medium text-secondary transition-transform duration-300 group-hover:translate-x-0.5">
            View details
            <ChevronRight className="size-3.5" />
          </span>
        </div>
      </button>
    </li>
  )
}

// Detail sheet: map replay of the stored route plus the AI summary.
function JourneyDetail({
  journey,
  onClose,
}: {
  journey: Journey
  onClose: () => void
}) {
  const [replaying, setReplaying] = useState(false)
  const [exporting, setExporting] = useState(false)
  const navigate = useNavigate()

  const { data: summary, loading: summaryLoading } = useAsync<AiJourneySummary | null>(
    () =>
      api
        .getJourneySummary(journey._id)
        .then((r) => r.summary)
        .catch(() => null),
  )

  // The measured record: stops, deviations, speeds and whether a guardian
  // actually responded. None of this is on the Journey document — it is
  // derived server-side from the stored track and timeline — so it needs the
  // full-summary endpoint rather than being recomputed here from thin air.
  const { data: full, loading: fullLoading } = useAsync<JourneySummary | null>(
    () =>
      api
        .getJourneyFullSummary(journey._id)
        .then((r) => r.summary)
        .catch(() => null),
  )

  const panelRef = useFocusTrap<HTMLDivElement>(true)
  useScrollLock(true)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  const markers = useMemo(
    () =>
      [
        pointMarker(journey.startLocation, "start", "Start"),
        pointMarker(journey.destination, "destination", "Destination"),
      ].filter(Boolean) as MapMarker[],
    [journey.startLocation, journey.destination],
  )

  const emergency = journey.hadEmergency || journey.status === "Emergency"

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center sm:items-center sm:p-4">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 bg-background/70 backdrop-blur-sm"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Journey details"
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full max-w-2xl animate-pop-in flex-col overflow-hidden rounded-t-3xl border border-border bg-[#0d1230]/97 backdrop-blur-2xl sm:rounded-3xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold tracking-tight">
              Journey details
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {journey.startedAt
                ? new Date(journey.startedAt).toLocaleString()
                : "Date unavailable"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="shrink-0 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          {/* Map preview, or the full animated replay once it is started */}
          {replaying ? (
            <div className="p-5 pb-0">
              <JourneyReplay journey={journey} />
              <button
                type="button"
                onClick={() => setReplaying(false)}
                className="mt-3 w-full rounded-xl border border-border px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Close replay
              </button>
            </div>
          ) : (
            <div className="relative h-56 w-full sm:h-64">
              <MapView
                markers={markers}
                polyline={journey.polyline}
                emergency={emergency}
                className="h-full w-full"
              />
              <button
                type="button"
                onClick={() => setReplaying(true)}
                className="absolute bottom-3 right-3 z-[500] inline-flex items-center gap-1.5 rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-3.5 py-2 text-xs font-semibold text-white shadow-[0_0_24px_-6px_rgba(168,85,247,0.9)] transition-transform hover:scale-105"
              >
                <Play className="size-3.5" />
                Replay journey
              </button>
            </div>
          )}

          <div className="space-y-4 p-5">
            {/* Full post-journey debrief, and the printable record. Export is
                offered here as well as on the summary page: someone filing a
                report is browsing history, not opening each journey first. */}
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => navigate(`/journey/${journey._id}/summary`)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/10 px-4 py-2.5 text-sm font-medium text-secondary transition-colors hover:bg-secondary/20"
              >
                <ClipboardList className="size-4" />
                Full summary
              </button>

              <button
                type="button"
                onClick={() => setExporting(true)}
                disabled={!full}
                title={
                  full
                    ? "Open a printable report for this journey"
                    : "Loading this journey's record…"
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {fullLoading && !full ? (
                  <Spinner className="size-4" />
                ) : (
                  <Printer className="size-4" />
                )}
                Export report
              </button>
            </div>

            {/* Route */}
            <div className="space-y-2.5">
              <Point
                icon={<MapPin className="size-4 text-secondary" />}
                label="From"
                value={journey.startLocation?.address ?? "Unknown"}
              />
              <Point
                icon={<Flag className="size-4 text-secondary" />}
                label="To"
                value={journey.destination?.address ?? "Unknown"}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <TravelModeBadge mode={journey.travelMode} />
              <RiskBadge risk={journey.riskLevel} />
              {journey.hadEmergency && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-1 text-[0.7rem] font-semibold text-rose-300 ring-1 ring-rose-500/40">
                  <Siren className="size-3" />
                  Emergency occurred
                </span>
              )}
              {journey.safeArrivalConfirmed && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[0.7rem] font-semibold text-emerald-300 ring-1 ring-emerald-500/40">
                  <CheckCircle2 className="size-3" />
                  Safe arrival confirmed
                </span>
              )}
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Detail
                label="Distance"
                value={
                  journey.distanceMeters
                    ? formatDistance(journey.distanceMeters)
                    : journey.routeDistance || "—"
                }
              />
              <Detail
                label="Duration"
                value={
                  journey.durationSeconds
                    ? formatDuration(journey.durationSeconds)
                    : journey.estimatedDuration || "—"
                }
              />
              <Detail
                label="Safety score"
                value={
                  full
                    ? `${full.safety.score}/100`
                    : journey.safetyScore
                      ? `${journey.safetyScore}/100`
                      : "—"
                }
              />
              <Detail label="Status" value={journey.status} />
            </div>

            {/* Measured record. Every figure here is either recorded or
                explicitly "Not recorded" — none of it is estimated to fill a
                cell, because a fabricated stop count on a safety record is
                worse than an empty one. */}
            {fullLoading && !full ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-[4.5rem] animate-pulse rounded-xl border border-border bg-input/25"
                  />
                ))}
              </div>
            ) : full ? (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <Detail
                    label="Stops"
                    value={
                      full.stats.stops != null ? String(full.stats.stops) : "Not recorded"
                    }
                    icon={<OctagonPause className="size-3.5" />}
                  />
                  <Detail
                    label="Avg speed"
                    value={
                      full.stats.averageSpeedKmh != null
                        ? `${full.stats.averageSpeedKmh} km/h`
                        : "Not recorded"
                    }
                    icon={<Gauge className="size-3.5" />}
                  />
                  <Detail
                    label="Max speed"
                    value={
                      full.stats.maxSpeedKmh != null
                        ? `${full.stats.maxSpeedKmh} km/h`
                        : "Not recorded"
                    }
                    icon={<Gauge className="size-3.5" />}
                  />
                  <Detail
                    label="Deviations"
                    value={String(full.stats.deviations)}
                    icon={<RouteIcon className="size-3.5" />}
                  />
                </div>

                {/* Guardian response. Only meaningful when an SOS was raised,
                    and it says so rather than showing a hollow "No". */}
                <div className="rounded-xl border border-border bg-input/25 p-3.5">
                  <p className="flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
                    <Users className="size-3.5 text-secondary" />
                    Guardian response
                  </p>

                  {!full.guardianResponse.applicable ? (
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      No SOS was raised on this journey, so there was nothing for a
                      guardian to acknowledge. {full.stats.guardianCount} guardian
                      {full.stats.guardianCount === 1 ? " was" : "s were"} watching,
                      with {full.stats.guardianCheckIns} check-in
                      {full.stats.guardianCheckIns === 1 ? "" : "s"}.
                    </p>
                  ) : full.guardianResponse.acknowledged ? (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-foreground">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300 ring-1 ring-emerald-500/40">
                        <CheckCircle2 className="size-3" />
                        {full.guardianResponse.guardianName ?? "A guardian"} responded
                      </span>
                      {full.guardianResponse.seconds != null && (
                        <span className="text-muted-foreground">
                          after {formatDuration(full.guardianResponse.seconds)}
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-200">
                      <Siren className="size-3.5 shrink-0 text-rose-300" />
                      An SOS was raised and no guardian acknowledged it.
                    </p>
                  )}
                </div>
              </>
            ) : null}

            {/* AI summary */}
            <div className="rounded-2xl border border-primary/25 bg-[linear-gradient(135deg,rgba(168,85,247,0.10),rgba(236,72,153,0.05))] p-4">
              <h3 className="flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
                <Sparkles className="size-3.5" />
                AI journey summary
              </h3>

              {summaryLoading ? (
                <div className="mt-3 space-y-2">
                  <div className="h-3 w-3/4 animate-pulse rounded bg-muted/40" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted/40" />
                </div>
              ) : summary ? (
                <div className="mt-2.5">
                  {summary.headline && (
                    <p className="text-sm font-medium text-foreground">
                      {summary.headline}
                    </p>
                  )}

                  {summary.good?.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-emerald-300">
                        What went well
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {summary.good.map((g) => (
                          <li
                            key={g}
                            className="flex items-start gap-2 text-xs text-muted-foreground"
                          >
                            <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-emerald-400" />
                            {g}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {summary.suggestions?.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-secondary">
                        For next time
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {summary.suggestions.map((s) => (
                          <li
                            key={s}
                            className="flex items-start gap-2 text-xs text-muted-foreground"
                          >
                            <span className="mt-1.5 size-1 shrink-0 rounded-full bg-secondary" />
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  No AI summary is available for this journey.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {exporting && full && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm">
              <Spinner className="size-6" />
            </div>
          }
        >
          <JourneyReport summary={full} onClose={() => setExporting(false)} />
        </Suspense>
      )}
    </div>
  )
}

function Point({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[0.65rem] uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className="block text-sm font-medium text-foreground">{value}</span>
      </span>
    </div>
  )
}

function Detail({
  label,
  value,
  icon,
}: {
  label: string
  value: string
  icon?: React.ReactNode
}) {
  // "Not recorded" is a different fact from a number, and is rendered as such
  // rather than in the same weight as a measurement.
  const recorded = value !== "Not recorded" && value !== "—"

  return (
    <div className="rounded-xl border border-border bg-input/25 p-3">
      <span className="flex items-center gap-1.5 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        {icon && <span className="text-secondary">{icon}</span>}
        {label}
      </span>
      <span
        className={cn(
          "mt-1 block truncate text-sm",
          recorded
            ? "font-semibold text-foreground"
            : "font-normal text-muted-foreground",
        )}
      >
        {value}
      </span>
    </div>
  )
}
