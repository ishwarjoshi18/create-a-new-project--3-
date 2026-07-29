// Journey Summary (Module 2) + AI Journey Insights (Module 3).
//
// The post-journey debrief. Every figure comes from one backend endpoint
// (/api/journey/:id/summary) which is also what the exported report reads, so
// the screen and the PDF can never disagree.
//
// The honesty rule from the backend carries through to the rendering: a null
// statistic is shown as "Not recorded", never as 0. A journey with no GPS
// track genuinely has no maximum speed, and printing "0 km/h" would be
// inventing a measurement.

import { lazy, Suspense, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  ArrowLeft,
  Award,
  Brain,
  ClipboardList,
  Clock,
  Flag,
  Gauge,
  ListTree,
  Route as RouteIcon,
  Ruler,
  ShieldAlert,
  Siren,
  Sparkles,
  TrendingUp,
  Users,
  FileDown,
  AlertTriangle,
  Timer,
  Octagon,
} from "lucide-react"

import { AppPage } from "@/components/sheild/app-page"
import { JourneyTimeline } from "@/components/sheild/journey-timeline"
import { CardSkeleton, ErrorState, PageLoader, Spinner } from "@/components/sheild/states"
import { api } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import { incidentCategory, incidentAge } from "@/lib/incidents"
import { cn } from "@/lib/utils"
import type { JourneySummary, TimelineSeverity } from "@/lib/types"

// The printable report pulls in its own print stylesheet and layout and is
// only needed when someone actually exports. Kept out of this chunk.
const JourneyReport = lazy(() =>
  import("@/components/sheild/journey-report").then((m) => ({
    default: m.JourneyReport,
  })),
)

const TONE_TEXT: Record<TimelineSeverity, string> = {
  info: "text-secondary",
  success: "text-emerald-300",
  warning: "text-amber-300",
  danger: "text-rose-300",
}

const TONE_CARD: Record<TimelineSeverity, string> = {
  info: "border-secondary/30 bg-secondary/[0.07]",
  success: "border-emerald-400/30 bg-emerald-400/[0.07]",
  warning: "border-amber-400/30 bg-amber-400/[0.07]",
  danger: "border-rose-500/40 bg-rose-500/[0.08]",
}

// "Not recorded" rather than a zero, wherever the backend returned null.
function orUnrecorded(
  value: number | null | undefined,
  format: (v: number) => string,
): string {
  return value === null || value === undefined ? "Not recorded" : format(value)
}

export default function JourneySummaryPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { ready } = useRequireAuth()

  const [showReport, setShowReport] = useState(false)

  const { data, loading, error, reload } = useAsync<JourneySummary | null>(
    async () => {
      if (!id) return null
      const { summary } = await api.getJourneyFullSummary(id)
      return summary
    },
    { enabled: ready && !!id },
  )

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title="Journey Summary"
      subtitle={
        data
          ? `${data.journey.from || "Start"} → ${data.journey.to || "Destination"}`
          : "Your post-journey debrief."
      }
      icon={<ClipboardList className="size-6 text-secondary" />}
    >
      {loading && !data ? (
        <div className="space-y-4">
          <CardSkeleton className="h-40" />
          <CardSkeleton className="h-56" />
          <CardSkeleton className="h-64" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ErrorState message="That journey could not be found." />
      ) : (
        <div className="space-y-5">
          {/* ============ Header: score + rating ============ */}
          <section
            className={cn(
              "rounded-2xl border p-6 text-center",
              TONE_CARD[data.safety.ratingTone],
            )}
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              <Award className="size-3.5" />
              Final safety score
            </span>

            <p
              className={cn(
                "mt-2 text-5xl font-semibold tracking-tight",
                TONE_TEXT[data.safety.ratingTone],
              )}
            >
              {data.safety.score}
              <span className="text-2xl text-muted-foreground">/100</span>
            </p>

            <p className="mt-1 text-sm font-medium">{data.safety.rating}</p>

            {/* The score is explainable: every deduction that produced it is
                listed, so it reads as a calculation rather than a verdict. */}
            {data.safety.deductions.length > 0 && (
              <ul className="mx-auto mt-4 max-w-sm space-y-1 text-left">
                {data.safety.deductions.map((d) => (
                  <li
                    key={d.label}
                    className="flex items-center justify-between gap-3 text-xs text-muted-foreground"
                  >
                    <span>{d.label}</span>
                    <span className="shrink-0 font-medium text-rose-300">
                      −{d.points}
                    </span>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 border-t border-border/60 pt-1 text-xs">
                  <span className="text-muted-foreground">
                    Route baseline
                    {data.safety.baseIsFallback && " (no route data)"}
                  </span>
                  <span className="font-medium text-foreground">{data.safety.base}</span>
                </li>
              </ul>
            )}

            {data.safety.baseIsFallback && (
              <p className="mx-auto mt-3 max-w-sm text-[0.7rem] leading-relaxed text-muted-foreground">
                Route safety data wasn&apos;t available for this journey, so a neutral
                baseline was used instead of a measured one.
              </p>
            )}
          </section>

          {/* ============ Statistics grid ============ */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat
              icon={<Ruler className="size-4 text-secondary" />}
              label="Total distance"
              value={
                data.stats.distanceMeters
                  ? formatDistance(data.stats.distanceMeters)
                  : "Not recorded"
              }
            />
            <Stat
              icon={<Clock className="size-4 text-secondary" />}
              label="Duration"
              value={
                data.stats.durationSeconds
                  ? formatDuration(data.stats.durationSeconds)
                  : "Not recorded"
              }
            />
            <Stat
              icon={<Gauge className="size-4 text-secondary" />}
              label="Average speed"
              value={orUnrecorded(data.stats.averageSpeedKmh, (v) => `${v} km/h`)}
              // A distance/duration average counts time spent stopped as
              // travel time, so it is labelled as the coarser figure it is.
              note={
                data.stats.averageSpeedDerivedFrom === "distance-over-duration"
                  ? "Includes time stopped"
                  : undefined
              }
            />
            <Stat
              icon={<TrendingUp className="size-4 text-secondary" />}
              label="Maximum speed"
              value={orUnrecorded(data.stats.maxSpeedKmh, (v) => `${v} km/h`)}
            />
            <Stat
              icon={<Octagon className="size-4 text-secondary" />}
              label="Stops taken"
              value={orUnrecorded(data.stats.stops, (v) => String(v))}
              note={data.stats.trackRecorded ? "2 min or longer" : undefined}
            />
            <Stat
              icon={<RouteIcon className="size-4 text-secondary" />}
              label="Route deviations"
              value={String(data.stats.deviations)}
            />
            <Stat
              icon={<Sparkles className="size-4 text-secondary" />}
              label="AI alerts"
              value={String(data.stats.aiAlerts)}
            />
            <Stat
              icon={<Users className="size-4 text-secondary" />}
              label="Guardian check-ins"
              value={String(data.stats.guardianCheckIns)}
            />
            <Stat
              icon={<Siren className="size-4 text-rose-300" />}
              label="SOS triggered"
              value={String(data.stats.sosCount)}
            />
            <Stat
              icon={<Timer className="size-4 text-secondary" />}
              label="Arrival time"
              value={
                data.journey.arrivalTime
                  ? new Date(data.journey.arrivalTime).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "Not recorded"
              }
            />
            <Stat
              icon={<Flag className="size-4 text-secondary" />}
              label="Checkpoints"
              value={String(data.stats.checkpoints)}
            />
            <Stat
              icon={<AlertTriangle className="size-4 text-amber-300" />}
              label="Incidents reported"
              value={String(data.stats.incidentCount)}
            />
          </section>

          {!data.stats.trackRecorded && (
            <p className="rounded-xl border border-border bg-input/20 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
              No location track was recorded for this journey, so speed and stop
              figures aren&apos;t available. Keep SHEild open during a journey to
              record them.
            </p>
          )}

          {/* ============ Selected route ============ */}
          {data.selectedRoute && (
            <section className="rounded-2xl glass p-5">
              <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <RouteIcon className="size-4 text-secondary" />
                Selected route
              </h2>

              <p className="mt-2 font-medium tracking-tight">
                {data.selectedRoute.summary || `Route ${data.selectedRoute.routeIndex + 1}`}
              </p>

              <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <MiniStat label="Distance" value={data.selectedRoute.distance || "—"} />
                <MiniStat label="Est. time" value={data.selectedRoute.duration || "—"} />
                <MiniStat
                  label="Safety score"
                  value={
                    data.selectedRoute.safetyScore
                      ? `${data.selectedRoute.safetyScore}/100`
                      : "—"
                  }
                />
                <MiniStat label="Risk" value={data.selectedRoute.riskLevel || "—"} />
              </div>

              {data.alternatives.length > 1 && (
                <div className="mt-4 border-t border-border/60 pt-3">
                  <p className="text-xs text-muted-foreground">
                    {data.alternatives.length - 1} alternative
                    {data.alternatives.length === 2 ? "" : "s"} were available
                  </p>
                </div>
              )}
            </section>
          )}

          {/* ============ AI summary (Module 2) ============ */}
          <section className="rounded-2xl glass p-5">
            <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Brain className="size-4 text-secondary" />
              What happened
            </h2>
            <p className="mt-2.5 text-pretty text-sm leading-relaxed text-foreground">
              {data.narrative}
            </p>

            {data.guardianResponse.applicable && (
              <div
                className={cn(
                  "mt-4 rounded-xl border px-4 py-3",
                  data.guardianResponse.acknowledged
                    ? TONE_CARD.success
                    : TONE_CARD.danger,
                )}
              >
                <p className="text-xs font-medium">
                  {data.guardianResponse.acknowledged
                    ? `Guardian responded in ${formatDuration(data.guardianResponse.seconds ?? 0)}`
                    : "No guardian acknowledged the SOS"}
                </p>
              </div>
            )}
          </section>

          {/* ============ Recommendations (Module 3) ============ */}
          {data.recommendations.length > 0 && (
            <section className="rounded-2xl glass p-5">
              <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Sparkles className="size-4 text-secondary" />
                Insights &amp; recommendations
              </h2>

              <ul className="mt-3 space-y-2.5">
                {data.recommendations.map((rec) => (
                  <li
                    key={`${rec.kind}-${rec.title}`}
                    className={cn("rounded-xl border p-3.5", TONE_CARD[rec.tone])}
                  >
                    <p
                      className={cn(
                        "text-sm font-medium tracking-tight",
                        TONE_TEXT[rec.tone],
                      )}
                    >
                      {rec.title}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {rec.detail}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* ============ Incidents reported ============ */}
          {data.incidents.length > 0 && (
            <section className="rounded-2xl glass p-5">
              <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <ShieldAlert className="size-4 text-secondary" />
                Incidents reported on this journey
              </h2>

              <ul className="mt-3 space-y-2">
                {data.incidents.map((incident) => {
                  const category = incidentCategory(incident.category)
                  return (
                    <li
                      key={incident._id}
                      className="flex items-start gap-3 rounded-xl border border-border bg-input/20 p-3"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1 size-2.5 shrink-0 rounded-full ring-2 ring-white/20"
                        style={{ background: category.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium tracking-tight">
                          {category.label}
                          {incident.anonymous && (
                            <span className="ml-2 rounded-full bg-white/10 px-1.5 py-0.5 text-[0.6rem] font-medium text-muted-foreground">
                              Anonymous
                            </span>
                          )}
                        </p>
                        {incident.description && (
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {incident.description}
                          </p>
                        )}
                        <p className="mt-1 text-[0.68rem] text-muted-foreground">
                          {incidentAge(incident.occurredAt)}
                          {incident.location.address && ` · ${incident.location.address}`}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {/* ============ Timeline (Module 1) ============ */}
          <section className="rounded-2xl glass p-5">
            <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <ListTree className="size-4 text-secondary" />
              Journey timeline
              <span className="ml-auto text-xs">{data.timeline.length} events</span>
            </h2>

            <div className="mt-4">
              <JourneyTimeline
                journeyId={data.journey._id}
                events={data.timeline}
              />
            </div>
          </section>

          {/* ============ Actions ============ */}
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setShowReport(true)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
            >
              <FileDown className="size-4" />
              Export report
            </button>
            <button
              type="button"
              onClick={() => navigate("/history")}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
            >
              <ArrowLeft className="size-4 text-secondary" />
              Back to history
            </button>
          </div>

          {showReport && (
            <Suspense
              fallback={
                <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                  <Spinner />
                  Preparing report…
                </div>
              }
            >
              <JourneyReport summary={data} onClose={() => setShowReport(false)} />
            </Suspense>
          )}
        </div>
      )}
    </AppPage>
  )
}

function Stat({
  icon,
  label,
  value,
  note,
}: {
  icon: React.ReactNode
  label: string
  value: string
  note?: string
}) {
  return (
    <div className="rounded-2xl glass p-4">
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
        {icon}
      </span>
      <p className="mt-2.5 truncate text-lg font-semibold tracking-tight" title={value}>
        {value}
      </p>
      <p className="text-[0.7rem] text-muted-foreground">{label}</p>
      {note && <p className="mt-0.5 text-[0.62rem] text-muted-foreground/70">{note}</p>}
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-sm font-semibold tracking-tight">{value}</p>
    </div>
  )
}
