import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  BarChart3,
  ShieldCheck,
  Flame,
  Award,
  TrendingUp,
  Siren,
  Route as RouteIcon,
  Clock,
  Users,
  CheckCircle2,
  Sparkles,
} from "lucide-react"

import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { Particles } from "@/components/sheild/particles"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { AiCard } from "@/components/sheild/ai-card"
import { SafetyAnalyticsPanel } from "@/components/sheild/safety-analytics-panel"
import { TravelModeIcon } from "@/components/sheild/travel-mode"
import { Counter } from "@/components/sheild/counter"
import { api } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import type {
  MonthlyAnalytics,
  TravelMode,
  TrendPoint,
  WeeklyAnalytics,
} from "@/lib/types"

type Range = "week" | "month"

export default function AnalyticsPage() {
  const navigate = useNavigate()
  const { ready } = useRequireAuth()
  const [range, setRange] = useState<Range>("month")

  // Loaded independently so one failing endpoint cannot blank the page —
  // the previous Promise.all meant either failure lost both.
  const weekly = useAsync(
    () => api.getWeeklyAnalytics().then((r) => r.analytics),
    { enabled: ready },
  )
  const monthly = useAsync(
    () => api.getMonthlyAnalytics().then((r) => r.analytics),
    { enabled: ready },
  )

  if (!ready) return <PageLoader />

  const w = weekly.data
  const m = monthly.data
  const loading = weekly.loading || monthly.loading
  const bothFailed = !!weekly.error && !!monthly.error

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.3),transparent_60%)] blur-3xl" />
      </div>
      <Particles count={10} />

      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-14 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-6xl">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
                <BarChart3 className="size-5 text-secondary" />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Safety analytics
                </h1>
                <p className="text-sm text-muted-foreground">
                  How your travel habits are trending.
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Time range"
              className="flex gap-1 rounded-full glass p-1"
            >
              {(["week", "month"] as Range[]).map((r) => (
                <button
                  key={r}
                  role="tab"
                  aria-selected={range === r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all duration-300 ${
                    range === r
                      ? "bg-[linear-gradient(120deg,#A855F7,#EC4899)] text-white shadow-[0_0_20px_-8px_rgba(168,85,247,0.95)]"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {r === "week" ? "This week" : "This month"}
                </button>
              ))}
            </div>
          </header>

          {bothFailed && (
            <div className="mt-6">
              <ErrorState
                message={weekly.error ?? "Couldn't load analytics."}
                onRetry={() => {
                  void weekly.reload()
                  void monthly.reload()
                }}
              />
            </div>
          )}

          {loading && !w && !m ? (
            <div className="mt-6 space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <CardSkeleton key={i} className="h-24" />
                ))}
              </div>
              <CardSkeleton className="h-64" />
              <CardSkeleton className="h-48" />
            </div>
          ) : (
            <>
              {/* Headline counters */}
              <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <MetricTile
                  icon={<ShieldCheck className="size-4" />}
                  label="Trust score"
                  value={w?.trustScore ?? m?.trustScore ?? 0}
                  suffix="/ 100"
                  accent
                />
                <MetricTile
                  icon={<Flame className="size-4" />}
                  label="Current streak"
                  value={w?.currentStreak ?? 0}
                  suffix={`best ${w?.longestStreak ?? 0}`}
                />
                <MetricTile
                  icon={<CheckCircle2 className="size-4" />}
                  label="Completion"
                  value={Math.round(
                    (range === "week" ? w?.completionRate : m?.completionRate) ?? 0,
                  )}
                  suffix="%"
                />
                <MetricTile
                  icon={<Siren className="size-4" />}
                  label="Emergencies"
                  value={
                    range === "week"
                      ? (w?.emergencyCount ?? 0)
                      : (m?.summary?.emergencyJourneys ?? 0)
                  }
                  suffix={emergencyRateLabel(range, w, m)}
                  danger={
                    (range === "week"
                      ? (w?.emergencyCount ?? 0)
                      : (m?.summary?.emergencyJourneys ?? 0)) > 0
                  }
                />
              </section>

              {/* Personal Safety Analytics.
                  Fetches independently, so a failure here shows a retry in
                  place rather than blanking the trends below it. */}
              <SafetyAnalyticsPanel enabled={ready} className="mt-4" />

              {/* AI patterns */}
              <AiCard context="analytics" className="mt-4" />

              {/* Trends */}
              <section className="mt-4 grid gap-4 lg:grid-cols-3">
                <div className="rounded-2xl glass p-5 lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                      <TrendingUp className="size-4 text-secondary" />
                      Journey trend
                    </h2>
                    <Legend />
                  </div>

                  {m?.journeyTrend?.length ? (
                    <TrendChart points={m.journeyTrend} />
                  ) : (
                    <EmptyChart
                      message="No journeys recorded yet"
                      hint="Your trend appears here after your first completed journey."
                      onAction={() => navigate("/start-journey")}
                    />
                  )}
                </div>

                <ScoreRing
                  score={w?.trustScore ?? m?.trustScore ?? 0}
                  level={w?.safetyLevel ?? m?.safetyLevel}
                  badge={w?.safetyBadge}
                />
              </section>

              {/* Rates */}
              <section className="mt-4 grid gap-4 sm:grid-cols-2">
                <ProgressCard
                  title="Safe journey rate"
                  value={Math.round(m?.safeJourneyPercentage ?? 0)}
                  detail={`${m?.summary?.safeJourneys ?? 0} of ${
                    m?.summary?.totalJourneys ?? 0
                  } journeys ended safely`}
                />
                <ProgressCard
                  title="Completion rate"
                  value={Math.round(
                    (range === "week" ? w?.completionRate : m?.completionRate) ?? 0,
                  )}
                  detail={`${m?.summary?.completedJourneys ?? 0} completed, ${
                    m?.summary?.cancelledJourneys ?? 0
                  } cancelled`}
                />
              </section>

              {/* Period summary */}
              <section className="mt-4 rounded-2xl glass p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  <RouteIcon className="size-4 text-secondary" />
                  {range === "week" ? "This week" : "This month"} at a glance
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {range === "week" ? (
                    <>
                      <Small label="Journeys" value={String(w?.thisWeek?.totalJourneys ?? 0)} />
                      <Small label="Completed" value={String(w?.thisWeek?.completedJourneys ?? 0)} />
                      <Small label="Emergencies" value={String(w?.thisWeek?.emergencyJourneys ?? 0)} />
                      <Small
                        label="Distance"
                        value={
                          w?.thisWeek?.distanceMeters
                            ? formatDistance(w.thisWeek.distanceMeters)
                            : "—"
                        }
                      />
                      <Small
                        label="Time"
                        value={
                          w?.thisWeek?.durationSeconds
                            ? formatDuration(w.thisWeek.durationSeconds)
                            : "—"
                        }
                      />
                    </>
                  ) : (
                    <>
                      <Small label="Journeys" value={String(m?.summary?.totalJourneys ?? 0)} />
                      <Small label="Completed" value={String(m?.summary?.completedJourneys ?? 0)} />
                      <Small label="Emergencies" value={String(m?.summary?.emergencyJourneys ?? 0)} />
                      <Small
                        label="Distance"
                        value={
                          m?.summary?.distanceMeters
                            ? formatDistance(m.summary.distanceMeters)
                            : "—"
                        }
                      />
                      <Small
                        label="Time"
                        value={
                          m?.summary?.durationSeconds
                            ? formatDuration(m.summary.durationSeconds)
                            : "—"
                        }
                      />
                    </>
                  )}
                </div>
              </section>

              {/* Travel modes */}
              <section className="mt-4 rounded-2xl glass p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  <Users className="size-4 text-secondary" />
                  How you travel
                </h2>
                {m?.travelModes?.length ? (
                  <div className="mt-4 space-y-3">
                    {m.travelModes.map((mode) => (
                      <div key={mode.travelMode} className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-secondary ring-1 ring-primary/40">
                          <TravelModeIcon
                            mode={mode.travelMode as TravelMode}
                            className="size-4"
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="font-medium text-foreground">
                              {mode.travelMode}
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {mode.journeys} journey{mode.journeys === 1 ? "" : "s"} ·{" "}
                              {Math.round(mode.percentage)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted/40">
                            <div
                              className="h-full rounded-full bg-[linear-gradient(90deg,#A855F7,#EC4899)] transition-all duration-1000"
                              style={{ width: `${Math.min(100, mode.percentage)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyInline message="No travel mode data yet." />
                )}
              </section>

              {/* Badges */}
              <section className="mt-4 rounded-2xl glass p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  <Award className="size-4 text-secondary" />
                  Badges &amp; achievements
                </h2>
                {w?.badges?.length ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {w.badges.map((badge) => (
                      <div
                        key={badge.code}
                        className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3.5 transition-transform duration-300 hover:-translate-y-0.5"
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 ring-1 ring-amber-400/40">
                          <Award className="size-5 text-amber-300" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {badge.name}
                          </p>
                          <p className="text-[0.7rem] text-muted-foreground">
                            {badge.unlockedAt
                              ? new Date(badge.unlockedAt).toLocaleDateString()
                              : "Unlocked"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl border border-dashed border-border bg-input/20 p-6 text-center">
                    <Award className="mx-auto size-8 text-muted-foreground/50" />
                    <p className="mt-2 text-sm font-medium text-foreground">
                      No badges yet
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Complete journeys safely to unlock your first achievement.
                    </p>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function emergencyRateLabel(
  range: Range,
  w: WeeklyAnalytics | null,
  m: MonthlyAnalytics | null,
) {
  const total =
    range === "week"
      ? (w?.thisWeek?.totalJourneys ?? 0)
      : (m?.summary?.totalJourneys ?? 0)
  const count =
    range === "week" ? (w?.emergencyCount ?? 0) : (m?.summary?.emergencyJourneys ?? 0)
  if (!total) return "no journeys"
  return `${Math.round((count / total) * 100)}% of journeys`
}

function MetricTile({
  icon,
  label,
  value,
  suffix,
  accent,
  danger,
}: {
  icon: React.ReactNode
  label: string
  value: number
  suffix?: string
  accent?: boolean
  danger?: boolean
}) {
  return (
    <div
      className={`rounded-2xl glass p-4 transition-all duration-300 hover:-translate-y-0.5 ${
        accent ? "ring-1 ring-secondary/40" : ""
      }`}
    >
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className={danger ? "text-rose-300" : "text-secondary"}>{icon}</span>
        {label}
      </span>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5">
        <Counter
          value={value}
          className={`text-2xl font-semibold tracking-tight ${
            danger ? "text-rose-300" : accent ? "text-secondary" : "text-foreground"
          }`}
        />
        {suffix && (
          <span className="text-[0.7rem] text-muted-foreground">{suffix}</span>
        )}
      </p>
    </div>
  )
}

function Legend() {
  return (
    <div className="flex items-center gap-3 text-[0.65rem] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-sm bg-[linear-gradient(180deg,#C084FC,#A855F7)]" />
        Total
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-sm bg-emerald-400" />
        Safe
      </span>
    </div>
  )
}

// Stacked bars: total journeys per day with the safe portion filled in.
function TrendChart({ points }: { points: TrendPoint[] }) {
  const max = useMemo(
    () => Math.max(1, ...points.map((p) => p.totalJourneys)),
    [points],
  )
  const allZero = useMemo(
    () => points.every((p) => p.totalJourneys === 0),
    [points],
  )

  if (allZero) {
    return (
      <EmptyChart
        message="No journeys in this period"
        hint="Bars appear here as you travel."
      />
    )
  }

  return (
    <div className="mt-5">
      <div className="flex h-40 items-end gap-[3px] overflow-x-auto pb-1">
        {points.map((p) => {
          const height = (p.totalJourneys / max) * 100
          const safeShare = p.totalJourneys
            ? (p.safeJourneys / p.totalJourneys) * 100
            : 0

          return (
            <div
              key={p.date}
              className="group relative flex h-full min-w-[8px] flex-1 flex-col justify-end"
            >
              <div
                className="relative w-full overflow-hidden rounded-t-sm bg-[linear-gradient(180deg,#C084FC,#A855F7)] transition-all duration-500 group-hover:brightness-125"
                style={{ height: `${Math.max(height, p.totalJourneys ? 4 : 0)}%` }}
              >
                <div
                  className="absolute inset-x-0 bottom-0 bg-emerald-400/90"
                  style={{ height: `${safeShare}%` }}
                />
              </div>

              <span className="pointer-events-none absolute -top-1 left-1/2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-border bg-[#121838] px-2 py-1 text-[0.65rem] text-foreground opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                {formatDay(p.date)} · {p.totalJourneys} total, {p.safeJourneys} safe
              </span>
            </div>
          )
        })}
      </div>

      <div className="mt-2 flex justify-between text-[0.65rem] text-muted-foreground">
        <span>{formatDay(points[0]?.date)}</span>
        <span>{formatDay(points[points.length - 1]?.date)}</span>
      </div>
    </div>
  )
}

function formatDay(date?: string) {
  if (!date) return ""
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return date
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

function ScoreRing({
  score,
  level,
  badge,
}: {
  score: number
  level?: string
  badge?: string
}) {
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const offset =
    circumference - (Math.min(100, Math.max(0, score)) / 100) * circumference

  return (
    <div className="flex flex-col items-center rounded-2xl glass p-5">
      <h2 className="self-start text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Trust score
      </h2>

      <div className="relative my-4">
        <svg width="140" height="140" viewBox="0 0 140 140" className="-rotate-90">
          <defs>
            <linearGradient id="analyticsScore" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
          </defs>
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="10"
            className="stroke-muted/40"
          />
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            stroke="url(#analyticsScore)"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{
              transition: "stroke-dashoffset 1.2s cubic-bezier(0.22,1,0.36,1)",
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Counter
            value={score}
            className="text-4xl font-semibold tracking-tight text-secondary"
          />
          <span className="text-[0.7rem] text-muted-foreground">out of 100</span>
        </div>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {level && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-secondary ring-1 ring-primary/40">
            <ShieldCheck className="size-3.5" />
            {level}
          </span>
        )}
        {badge && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-400/40">
            <Award className="size-3.5" />
            {badge}
          </span>
        )}
      </div>
    </div>
  )
}

function ProgressCard({
  title,
  value,
  detail,
}: {
  title: string
  value: number
  detail: string
}) {
  return (
    <div className="rounded-2xl glass p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h3>
        <Counter
          value={value}
          suffix="%"
          className="text-xl font-semibold tracking-tight text-secondary"
        />
      </div>
      <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
        <div
          className="h-full rounded-full bg-[linear-gradient(90deg,#A855F7,#EC4899)] transition-all duration-1000"
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
      <p className="mt-2.5 text-xs text-muted-foreground">{detail}</p>
    </div>
  )
}

function Small({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-input/25 p-3">
      <span className="block text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 block truncate text-sm font-semibold text-foreground">
        {value}
      </span>
    </div>
  )
}

function EmptyChart({
  message,
  hint,
  onAction,
}: {
  message: string
  hint: string
  onAction?: () => void
}) {
  return (
    <div className="mt-5 rounded-xl border border-dashed border-border bg-input/20 p-8 text-center">
      <Sparkles className="mx-auto size-8 text-muted-foreground/50" />
      <p className="mt-2 text-sm font-medium text-foreground">{message}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      {onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-4 py-2 text-xs font-semibold text-white shadow-[0_0_20px_-6px_rgba(168,85,247,0.9)] transition-transform hover:scale-105"
        >
          <Clock className="size-3.5" />
          Start your first journey
        </button>
      )}
    </div>
  )
}

function EmptyInline({ message }: { message: string }) {
  return (
    <p className="mt-3 rounded-xl border border-dashed border-border bg-input/20 p-4 text-center text-xs text-muted-foreground">
      {message}
    </p>
  )
}
