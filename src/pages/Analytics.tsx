import {
  BarChart3,
  ShieldCheck,
  Flame,
  Award,
  Siren,
  TrendingUp,
  CheckCircle2,
  Trophy,
  Navigation,
  PieChart,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import {
  CardSkeleton,
  EmptyState,
  ErrorState,
  PageLoader,
} from "@/components/sheild/states"
import { TravelModeIcon } from "@/components/sheild/travel-mode"
import { api } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance } from "@/lib/geo"
import type { MonthlyAnalytics, WeeklyAnalytics } from "@/lib/types"

type AnalyticsData = {
  weekly: WeeklyAnalytics
  monthly: MonthlyAnalytics
}

export default function AnalyticsPage() {
  const { ready } = useRequireAuth()

  const { data, loading, error, reload } = useAsync<AnalyticsData>(async () => {
    const [{ analytics: weekly }, { analytics: monthly }] = await Promise.all([
      api.getWeeklyAnalytics(),
      api.getMonthlyAnalytics(),
    ])
    return { weekly, monthly }
  }, { enabled: ready })

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title="Safety Analytics"
      subtitle="Your trust score, streaks and journey trends over time."
      icon={<BarChart3 className="size-6 text-secondary" />}
    >
      {loading && !data ? (
        <div className="space-y-4">
          <CardSkeleton className="h-28" />
          <CardSkeleton className="h-48" />
          <CardSkeleton className="h-48" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : data ? (
        <div className="space-y-5">
          {/* Headline stats */}
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              icon={<ShieldCheck className="size-4 text-secondary" />}
              value={String(data.weekly.trustScore)}
              label="Trust score"
            />
            <StatTile
              icon={<Award className="size-4 text-secondary" />}
              value={data.weekly.safetyLevel}
              label="Safety level"
            />
            <StatTile
              icon={<Flame className="size-4 text-secondary" />}
              value={String(data.weekly.currentStreak)}
              label="Current streak"
            />
            <StatTile
              icon={<Trophy className="size-4 text-secondary" />}
              value={String(data.weekly.longestStreak)}
              label="Longest streak"
            />
          </section>

          {/* This week */}
          <section className="rounded-2xl glass p-6">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <TrendingUp className="size-4 text-secondary" />
              This week
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Last {data.weekly.period.days} days
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Metric
                label="Safe journeys"
                value={String(data.weekly.safeJourneysThisWeek)}
                icon={<CheckCircle2 className="size-3.5 text-secondary" />}
              />
              <Metric
                label="Emergencies"
                value={String(data.weekly.emergencyCount)}
                icon={<Siren className="size-3.5 text-secondary" />}
              />
              <Metric
                label="Day streak"
                value={String(data.weekly.currentDayStreak)}
                icon={<Flame className="size-3.5 text-secondary" />}
              />
            </div>

            <div className="mt-5">
              <ProgressBar
                label="Completion rate"
                percent={data.weekly.completionRate}
              />
            </div>
          </section>

          {/* Monthly trend */}
          <section className="rounded-2xl glass p-6">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <BarChart3 className="size-4 text-secondary" />
              Journey trend
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Last {data.monthly.period.days} days
            </p>

            <TrendChart
              points={data.monthly.journeyTrend.map((p) => ({
                date: p.date,
                value: p.totalJourneys,
                highlight: p.safeJourneys,
              }))}
            />

            <div className="mt-5">
              <ProgressBar
                label="Safe journey percentage"
                percent={data.monthly.safeJourneyPercentage}
              />
            </div>
          </section>

          {/* Emergency trend */}
          <section className="rounded-2xl glass p-6">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <Siren className="size-4 text-secondary" />
              Emergency trend
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {data.monthly.summary.emergencyJourneys} emergenc
              {data.monthly.summary.emergencyJourneys === 1 ? "y" : "ies"} in the
              last {data.monthly.period.days} days
            </p>

            <TrendChart
              tone="danger"
              points={data.monthly.emergencyTrend.map((p) => ({
                date: p.date,
                value: p.emergencyJourneys,
              }))}
            />
          </section>

          {/* Travel modes */}
          <section className="rounded-2xl glass p-6">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <PieChart className="size-4 text-secondary" />
              How you travel
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Last {data.monthly.period.days} days
            </p>

            {data.monthly.travelModes.length > 0 ? (
              <div className="mt-4 space-y-3">
                {data.monthly.travelModes.map((m) => (
                  <div key={m.travelMode}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 text-foreground">
                        <TravelModeIcon
                          mode={m.travelMode}
                          className="size-3.5 text-secondary"
                        />
                        {m.travelMode}
                      </span>
                      <span className="text-muted-foreground">
                        {m.journeys} journey{m.journeys === 1 ? "" : "s"} ·{" "}
                        {m.percentage}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted/40">
                      <div
                        className="h-full rounded-full bg-[linear-gradient(90deg,#A855F7,#EC4899)] transition-all duration-700"
                        style={{ width: `${Math.max(2, m.percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No journeys in this period yet.
              </p>
            )}
          </section>

          {/* Badges */}
          <section className="rounded-2xl glass p-6">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <Award className="size-4 text-secondary" />
              Badges earned
            </h2>
            {data.weekly.badges.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {data.weekly.badges.map((badge) => (
                  <span
                    key={badge.code}
                    title={`Unlocked ${new Date(badge.unlockedAt).toLocaleDateString()}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary/10 px-3 py-1.5 text-xs font-medium text-secondary"
                  >
                    <Award className="size-3.5" />
                    {badge.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No badges yet — complete a journey to start unlocking them.
              </p>
            )}
          </section>

          {/* Lifetime */}
          <section className="rounded-2xl glass p-6">
            <h2 className="flex items-center gap-2 font-semibold tracking-tight">
              <Navigation className="size-4 text-secondary" />
              Lifetime totals
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Metric
                label="Total journeys"
                value={String(data.weekly.lifetime.totalJourneys ?? 0)}
              />
              <Metric
                label="Completed"
                value={String(data.weekly.lifetime.completedJourneys ?? 0)}
              />
              <Metric
                label="Emergencies"
                value={String(data.weekly.lifetime.emergencyJourneys ?? 0)}
              />
              <Metric
                label="Distance"
                value={formatDistance(
                  data.weekly.lifetime.totalDistanceMeters ?? 0,
                )}
              />
            </div>
          </section>
        </div>
      ) : (
        <EmptyState
          icon={<BarChart3 className="size-5 text-secondary" />}
          title="No analytics yet"
          desc="Complete a journey to start building your safety analytics."
        />
      )}
    </AppPage>
  )
}

function StatTile({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode
  value: string
  label: string
}) {
  return (
    <div className="rounded-2xl glass p-4">
      <span className="flex size-9 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
        {icon}
      </span>
      <p className="mt-3 line-clamp-1 text-lg font-semibold tracking-tight">
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function Metric({
  label,
  value,
  icon,
}: {
  label: string
  value: string
  icon?: React.ReactNode
}) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold tracking-tight">{value}</p>
    </div>
  )
}

function ProgressBar({ label, percent }: { label: string; percent: number }) {
  return (
    <>
      <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span>{percent}%</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
        <div
          className="h-full rounded-full bg-[linear-gradient(90deg,#A855F7,#EC4899)] transition-all duration-700"
          style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
        />
      </div>
    </>
  )
}

// Lightweight bar chart. Renders inline rather than pulling in a chart
// library, keeping the existing visual language and bundle size.
function TrendChart({
  points,
  tone = "brand",
}: {
  points: { date: string; value: number; highlight?: number }[]
  tone?: "brand" | "danger"
}) {
  const max = Math.max(1, ...points.map((p) => p.value))
  const total = points.reduce((sum, p) => sum + p.value, 0)

  if (total === 0) {
    return (
      <p className="mt-4 text-sm text-muted-foreground">
        Nothing recorded in this period yet.
      </p>
    )
  }

  const barClass =
    tone === "danger"
      ? "bg-[linear-gradient(180deg,#FB7185,#E11D48)]"
      : "bg-[linear-gradient(180deg,#C084FC,#EC4899)]"

  return (
    <div className="mt-4">
      <div className="flex h-32 items-end gap-[3px] overflow-x-auto">
        {points.map((p) => {
          const height = p.value === 0 ? 2 : Math.max(6, (p.value / max) * 100)
          return (
            <div
              key={p.date}
              title={`${p.date}: ${p.value}${
                p.highlight != null ? ` (${p.highlight} safe)` : ""
              }`}
              className="flex min-w-[6px] flex-1 flex-col justify-end"
            >
              <div
                className={`w-full rounded-t ${
                  p.value === 0 ? "bg-muted/40" : barClass
                }`}
                style={{ height: `${height}%` }}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
        <span>{points[0]?.date}</span>
        <span>{points[points.length - 1]?.date}</span>
      </div>
    </div>
  )
}
