import { useNavigate } from "react-router-dom"
import { useEffect, useState } from "react"
import {
  ShieldCheck,
  Users,
  Navigation,
  Siren,
  Bot,
  UserCog,
  ChevronRight,
  Mic,
  X,
  Activity,
  CheckCircle2,
  CircleDot,
  History,
  BarChart3,
  Flame,
  Sparkles,
  Route,
  TrendingUp,
} from "lucide-react"
import { Particles } from "@/components/sheild/particles"
import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { VoiceTrigger } from "@/components/sheild/voice-trigger"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { AiInsightsCard } from "@/components/sheild/ai-insights-card"
import { api, ApiError } from "@/lib/api"
import { useFocusTrap, useScrollLock } from "@/lib/focus"
import { saveUser } from "@/lib/auth"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import type { Journey, User, WeeklyAnalytics } from "@/lib/types"

type Action = {
  key: string
  icon: React.ReactNode
  title: string
  desc: string
  href?: string
  accent?: boolean
  onClick?: () => void
}

type DashboardData = {
  user: User
  journey: Journey | null
  analytics: WeeklyAnalytics | null
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const { user: cachedUser, ready } = useRequireAuth()
  const [voiceOpen, setVoiceOpen] = useState(false)
  const voiceRef = useFocusTrap<HTMLDivElement>(voiceOpen)
  useScrollLock(voiceOpen)

  const {
    data,
    loading,
    error,
    reload,
  } = useAsync<DashboardData>(async () => {
    const { user } = await api.getProfile()

    // Keep the cached user fresh for pages that read it synchronously.
    saveUser(user)

    // A missing active journey is a 404 by design, not a failure.
    const journey = await api
      .getCurrentJourney(user.sheildId)
      .then((r) => r.journey)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) return null
        throw err
      })

    // Analytics are supplementary: never block the dashboard on them.
    const analytics = await api
      .getWeeklyAnalytics()
      .then((r) => r.analytics)
      .catch(() => null)

    return { user, journey, analytics }
  }, { enabled: ready })

  // Insights load independently so a slow or failing AI layer never delays
  // the rest of the dashboard.
  const {
    data: insightsData,
    loading: insightsLoading,
    error: insightsError,
  } = useAsync(() => api.getInsights(), { enabled: ready })

  // Escape closes the voice overlay.
  useEffect(() => {
    if (!voiceOpen) return
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setVoiceOpen(false)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [voiceOpen])

  if (!ready) return <PageLoader />

  const user = data?.user ?? cachedUser
  const analytics = data?.analytics ?? null
  const trustScore = user?.trustScore ?? analytics?.trustScore ?? 0
  const scoreState =
    trustScore >= 85 ? "Safe" : trustScore >= 70 ? "Moderate" : "Alert"

  const name = user?.fullName?.split(" ")[0] ?? "there"
  const streak = user?.safetyStreak ?? analytics?.currentStreak ?? 0
  const guardianCount = user?.guardianIds?.length ?? 0
  const safeJourneys =
    user?.totalSafeJourneys ?? analytics?.thisWeek?.completedJourneys ?? 0
  const completionRate = analytics?.completionRate ?? 0

  const today = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  })

  const actions: Action[] = [
    {
      key: "journey",
      icon: <Navigation className="size-5 text-secondary" />,
      title: "Start Journey",
      desc: "Plan a route, analyze safety, and travel watched over.",
      href: "/start-journey",
      accent: true,
    },
    {
      key: "guardians",
      icon: <Users className="size-5 text-secondary" />,
      title: "Guardian Circle",
      desc: "Manage the trusted people who look out for you.",
      href: "/guardian",
    },
    {
      key: "history",
      icon: <History className="size-5 text-secondary" />,
      title: "Journey History",
      desc: "Review every journey you've taken with SHEild.",
      href: "/history",
    },
    {
      key: "analytics",
      icon: <BarChart3 className="size-5 text-secondary" />,
      title: "Safety Analytics",
      desc: "Track your trust score, streaks and weekly trends.",
      href: "/analytics",
    },
    {
      key: "voice",
      icon: <Mic className="size-5 text-secondary" />,
      title: "Voice Trigger",
      desc: "Hands-free safety. Say a command to act instantly.",
      onClick: () => setVoiceOpen(true),
    },
    {
      key: "sos",
      icon: <Siren className="size-5 text-secondary" />,
      title: "Emergency SOS",
      desc: "Instantly alert guardians with your live location.",
      href: "/sos",
    },
    {
      key: "assistant",
      icon: <Bot className="size-5 text-secondary" />,
      title: "AI Assistant",
      desc: "Ask safety questions and get instant guidance.",
      href: "/assistant",
    },
    {
      key: "profile",
      icon: <UserCog className="size-5 text-secondary" />,
      title: "Profile",
      desc: "Update your details and account preferences.",
      href: "/profile",
    },
  ]

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.35),transparent_60%)] blur-3xl" />
        <div
          className="absolute -right-32 top-20 size-[30rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.28),transparent_60%)] blur-3xl"
          style={{ animationDelay: "5s" }}
        />
      </div>
      <Particles count={14} />

      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-14 pt-20 sm:px-6 lg:pt-10 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-6xl">
          {/* Greeting */}
          <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full glass px-3.5 py-1.5 text-xs font-medium text-secondary">
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-secondary opacity-75" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-secondary" />
                </span>
                You&apos;re protected · {today}
              </span>
              <h1 className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                Welcome back,{" "}
                <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
                  {name}
                </span>
              </h1>
              <p className="mt-2 max-w-xl text-pretty text-sm text-muted-foreground">
                Your guardian circle is active and every journey is watched over.
              </p>
            </div>

            <button
              type="button"
              onClick={() => navigate("/start-journey")}
              className="group inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-white shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_40px_-6px_rgba(168,85,247,1)]"
            >
              <Navigation className="size-4 transition-transform duration-300 group-hover:rotate-12" />
              Start a journey
            </button>
          </header>

          {error && (
            <div className="mt-8">
              <ErrorState message={error} onRetry={reload} />
            </div>
          )}

          {/* Stat strip */}
          <section className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile
              icon={<Flame className="size-4" />}
              label="Safety streak"
              value={streak}
              suffix={streak === 1 ? "journey" : "journeys"}
              loading={loading && !data}
            />
            <StatTile
              icon={<Users className="size-4" />}
              label="Guardians"
              value={guardianCount}
              suffix={guardianCount === 1 ? "linked" : "linked"}
              loading={loading && !data}
            />
            <StatTile
              icon={<Route className="size-4" />}
              label="Safe journeys"
              value={safeJourneys}
              suffix="completed"
              loading={loading && !data}
            />
            <StatTile
              icon={<TrendingUp className="size-4" />}
              label="Completion"
              value={Math.round(completionRate)}
              suffix="% success"
              loading={loading && !data}
            />
          </section>

          {/* Score + journey status */}
          <section className="mt-4 grid gap-4 lg:grid-cols-3">
            {loading && !data ? (
              <>
                <CardSkeleton className="h-72 lg:col-span-2" />
                <CardSkeleton className="h-72" />
              </>
            ) : (
              <>
                <SheScoreCard
                  score={trustScore}
                  state={scoreState}
                  safetyLevel={user?.safetyLevel}
                  streak={streak}
                />
                <JourneyStatusCard
                  journey={data?.journey ?? null}
                  guardianCount={guardianCount}
                  onTrack={() => navigate("/live-tracking")}
                />
              </>
            )}
          </section>

          {/* AI safety insights */}
          <section className="mt-4">
            <AiInsightsCard
              insights={insightsData?.insights ?? []}
              loading={insightsLoading}
              error={insightsError}
            />
          </section>

          <div className="mt-10 flex items-center gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Quick actions
            </h2>
            <span className="h-px flex-1 bg-gradient-to-r from-border to-transparent" />
          </div>
          <section className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {actions.map((a) => (
              <ActionCard
                key={a.key}
                action={a}
                onNavigate={(href) => navigate(href)}
              />
            ))}
          </section>
        </div>
      </main>

      {voiceOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-background/70 backdrop-blur-sm"
            onClick={() => setVoiceOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={voiceRef}
            role="dialog"
            aria-modal="true"
            aria-label="Voice trigger"
            tabIndex={-1}
            className="relative w-full max-w-md animate-pop-in rounded-2xl glass p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                <Mic className="size-5 text-secondary" />
                Voice Trigger
              </h3>
              <button
                type="button"
                onClick={() => setVoiceOpen(false)}
                className="flex size-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-input/50 hover:text-foreground"
                aria-label="Close voice trigger"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-5">
              <VoiceTrigger />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function StatTile({
  icon,
  label,
  value,
  suffix,
  loading,
}: {
  icon: React.ReactNode
  label: string
  value: number
  suffix: string
  loading: boolean
}) {
  return (
    <div className="rounded-2xl glass p-4 transition-colors duration-300 hover:border-primary/30">
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      {loading ? (
        <div className="mt-3 h-7 w-16 animate-pulse rounded-md bg-muted/40" />
      ) : (
        <p className="mt-2 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tracking-tight text-foreground">
            {value}
          </span>
          <span className="text-xs text-muted-foreground">{suffix}</span>
        </p>
      )}
    </div>
  )
}

function SheScoreCard({
  score,
  state,
  safetyLevel,
  streak,
}: {
  score: number
  state: "Safe" | "Moderate" | "Alert"
  safetyLevel?: string
  streak: number
}) {
  const tone =
    state === "Safe"
      ? {
          ring: "ring-secondary/50",
          text: "text-secondary",
          bg: "bg-secondary/10",
          from: "#A855F7",
          to: "#EC4899",
        }
      : state === "Moderate"
        ? {
            ring: "ring-amber-400/50",
            text: "text-amber-300",
            bg: "bg-amber-400/10",
            from: "#FBBF24",
            to: "#F59E0B",
          }
        : {
            ring: "ring-rose-500/50",
            text: "text-rose-300",
            bg: "bg-rose-500/10",
            from: "#FB7185",
            to: "#E11D48",
          }

  const radius = 52
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (Math.min(100, Math.max(0, score)) / 100) * circumference

  return (
    <div className="relative overflow-hidden rounded-2xl glass p-6 lg:col-span-2">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.22),transparent_65%)] blur-2xl"
      />

      <div className="relative flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <ShieldCheck className="size-4 text-secondary" />
          SHE Score
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${tone.bg} ${tone.text} ${tone.ring}`}
        >
          <CircleDot className="size-3" />
          {state}
        </span>
      </div>

      <div className="relative mt-5 flex flex-col items-center gap-6 sm:flex-row sm:items-center">
        {/* Radial gauge */}
        <div className="relative shrink-0">
          <svg width="140" height="140" viewBox="0 0 140 140" className="-rotate-90">
            <defs>
              <linearGradient id="scoreGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={tone.from} />
                <stop offset="100%" stopColor={tone.to} />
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
              stroke="url(#scoreGradient)"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(0.22,1,0.36,1)" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-4xl font-semibold tracking-tight ${tone.text}`}>
              {score}
            </span>
            <span className="text-[0.7rem] text-muted-foreground">out of 100</span>
          </div>
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {state === "Safe"
              ? "Your surroundings look safe. Guardians are on standby."
              : state === "Moderate"
                ? "Stay alert in this area. Keep your guardians close."
                : "Caution advised. Consider triggering SOS if you feel unsafe."}
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            {safetyLevel && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-secondary ring-1 ring-primary/40">
                <ShieldCheck className="size-3.5" />
                {safetyLevel}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-secondary ring-1 ring-primary/40">
              <Flame className="size-3.5" />
              {streak} safe journey{streak === 1 ? "" : "s"} in a row
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function JourneyStatusCard({
  journey,
  guardianCount,
  onTrack,
}: {
  journey: Journey | null
  guardianCount: number
  onTrack: () => void
}) {
  const route = journey
    ? `${journey.startLocation?.address ?? "Start"} → ${
        journey.destination?.address ?? "Destination"
      }`
    : "None"

  const emergency = journey?.status === "Emergency"

  return (
    <div className="flex flex-col rounded-2xl glass p-6">
      <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Activity className="size-4 text-secondary" />
        Journey status
      </span>

      <div className="mt-4 space-y-3">
        <StatusRow label="Active journey" value={route} ok={!!journey} />
        <StatusRow
          label="Guardian connected"
          value={guardianCount > 0 ? `${guardianCount} active` : "None linked yet"}
          ok={guardianCount > 0}
        />
        <StatusRow
          label="Safety status"
          value={emergency ? "Emergency active" : journey ? "Tracking" : "Protected"}
          ok={!emergency}
        />
      </div>

      {journey && (
        <button
          type="button"
          onClick={onTrack}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15 lg:mt-auto lg:pt-2.5"
        >
          <Sparkles className="size-4 text-secondary" />
          View live tracking
        </button>
      )}
    </div>
  )
}

function StatusRow({
  label,
  value,
  ok,
}: {
  label: string
  value: string
  ok: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 text-right font-medium text-foreground">
        {ok && <CheckCircle2 className="size-3.5 shrink-0 text-secondary" />}
        <span className="line-clamp-1">{value}</span>
      </span>
    </div>
  )
}

function ActionCard({
  action,
  onNavigate,
}: {
  action: Action
  onNavigate: (href: string) => void
}) {
  function handle() {
    if (action.onClick) action.onClick()
    else if (action.href) onNavigate(action.href)
  }

  return (
    <button
      type="button"
      onClick={handle}
      className={`group relative flex w-full flex-col items-start overflow-hidden rounded-2xl glass p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_0_28px_-8px_rgba(168,85,247,0.7)] ${
        action.accent ? "ring-1 ring-secondary/40" : ""
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-10 size-28 rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.28),transparent_65%)] opacity-0 blur-xl transition-opacity duration-300 group-hover:opacity-100"
      />
      <span className="relative flex size-11 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40 transition-transform duration-300 group-hover:scale-110">
        {action.icon}
      </span>
      <h3 className="relative mt-4 flex w-full items-center justify-between font-semibold tracking-tight">
        {action.title}
        <ChevronRight className="size-4 text-muted-foreground transition-transform duration-300 group-hover:translate-x-1 group-hover:text-secondary" />
      </h3>
      <p className="relative mt-1.5 text-sm leading-relaxed text-muted-foreground">
        {action.desc}
      </p>
    </button>
  )
}
