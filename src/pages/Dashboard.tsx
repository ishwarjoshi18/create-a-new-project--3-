import { useNavigate } from "react-router-dom"
import { useState } from "react"
import {
  ShieldCheck,
  Users,
  LogOut,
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
} from "lucide-react"
import { Particles } from "@/components/sheild/particles"
import { VoiceTrigger } from "@/components/sheild/voice-trigger"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { AiInsightsCard } from "@/components/sheild/ai-insights-card"
import { api, ApiError } from "@/lib/api"
import { clearAuth, saveUser } from "@/lib/auth"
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
  const [loggingOut, setLoggingOut] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)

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

  function handleLogout() {
    setLoggingOut(true)
    clearAuth()
    setTimeout(() => navigate("/"), 500)
  }

  if (!ready) return <PageLoader />

  const user = data?.user ?? cachedUser
  const trustScore = user?.trustScore ?? data?.analytics?.trustScore ?? 0
  const scoreState =
    trustScore >= 85 ? "Safe" : trustScore >= 70 ? "Moderate" : "Alert"

  const name = user?.fullName?.split(" ")[0] ?? "there"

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
    {
      key: "logout",
      icon: <LogOut className="size-5 text-secondary" />,
      title: "Log out",
      desc: "Sign out and return to the SHEild home page.",
      onClick: handleLogout,
    },
  ]

  return (
    <main className="relative isolate min-h-screen overflow-hidden bg-background px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.35),transparent_60%)] blur-3xl" />
        <div
          className="absolute -right-32 top-20 size-[30rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.28),transparent_60%)] blur-3xl"
          style={{ animationDelay: "5s" }}
        />
      </div>
      <Particles count={14} />

      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between rounded-2xl glass px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
              <ShieldCheck className="size-5 text-secondary" />
            </span>
            <span className="text-lg font-semibold tracking-tight">
              SH<span className="text-secondary">E</span>ild
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="inline-flex items-center gap-2 rounded-full border border-secondary/40 bg-secondary/5 px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15 disabled:opacity-60"
          >
            {loggingOut ? (
              <span className="size-4 animate-spin rounded-full border-2 border-secondary/40 border-t-secondary" />
            ) : (
              <LogOut className="size-4" />
            )}
            Log out
          </button>
        </header>

        <section className="mt-8">
          <span className="inline-flex items-center gap-2 rounded-full glass px-4 py-1.5 text-xs font-medium text-secondary">
            <ShieldCheck className="size-3.5" />
            You&apos;re protected
          </span>
          <h1 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
            Welcome back,{" "}
            <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
              {name}
            </span>
          </h1>
          <p className="mt-2 max-w-xl text-pretty text-muted-foreground">
            Your guardian circle is active and your journey is being watched
            over. Choose an action below to stay protected.
          </p>
        </section>

        {error && (
          <div className="mt-8">
            <ErrorState message={error} onRetry={reload} />
          </div>
        )}

        <section className="mt-8 grid gap-4 lg:grid-cols-3">
          {loading && !data ? (
            <>
              <CardSkeleton className="h-64 lg:col-span-2" />
              <CardSkeleton className="h-64" />
            </>
          ) : (
            <>
              <SheScoreCard
                score={trustScore}
                state={scoreState}
                safetyLevel={user?.safetyLevel}
                streak={user?.safetyStreak ?? data?.analytics?.currentStreak ?? 0}
              />
              <JourneyStatusCard
                journey={data?.journey ?? null}
                guardianCount={user?.guardianIds?.length ?? 0}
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

        <h2 className="mt-8 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Quick actions
        </h2>
        <section className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {actions.map((a) => (
            <ActionCard key={a.key} action={a} onNavigate={(href) => navigate(href)} />
          ))}
        </section>
      </div>

      {voiceOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-background/70 backdrop-blur-sm"
            onClick={() => setVoiceOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-md animate-pop-in rounded-2xl glass p-6">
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
    </main>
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
      ? { ring: "ring-secondary/50", text: "text-secondary", bg: "bg-secondary/10" }
      : state === "Moderate"
        ? { ring: "ring-amber-400/50", text: "text-amber-300", bg: "bg-amber-400/10" }
        : { ring: "ring-rose-500/50", text: "text-rose-300", bg: "bg-rose-500/10" }

  return (
    <div className="rounded-2xl glass p-6 lg:col-span-2">
      <div className="flex items-center justify-between">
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
      <div className="mt-4 flex items-end gap-2">
        <span className={`text-5xl font-semibold tracking-tight ${tone.text}`}>
          {score}
        </span>
        <span className="mb-1 text-sm text-muted-foreground">/ 100</span>
      </div>
      <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
        <div
          className="h-full rounded-full bg-[linear-gradient(90deg,#A855F7,#EC4899)] transition-all duration-700"
          style={{ width: `${score}%` }}
        />
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        {state === "Safe"
          ? "Your surroundings look safe. Guardians are on standby."
          : state === "Moderate"
            ? "Stay alert in this area. Keep your guardians close."
            : "Caution advised. Consider triggering SOS if you feel unsafe."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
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
  )
}

function JourneyStatusCard({
  journey,
  guardianCount,
}: {
  journey: Journey | null
  guardianCount: number
}) {
  const route = journey
    ? `${journey.startLocation?.address ?? "Start"} → ${
        journey.destination?.address ?? "Destination"
      }`
    : "None"

  const emergency = journey?.status === "Emergency"

  return (
    <div className="rounded-2xl glass p-6">
      <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Activity className="size-4 text-secondary" />
        Journey status
      </span>
      <div className="mt-4 space-y-3">
        <StatusRow label="Active journey" value={route} ok={!!journey} />
        <StatusRow
          label="Guardian connected"
          value={
            guardianCount > 0
              ? `${guardianCount} active`
              : "None linked yet"
          }
          ok={guardianCount > 0}
        />
        <StatusRow
          label="Safety status"
          value={
            emergency ? "Emergency active" : journey ? "Tracking" : "Protected"
          }
          ok={!emergency}
        />
      </div>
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
      className={`group flex w-full flex-col items-start rounded-2xl glass p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_0_28px_-8px_rgba(168,85,247,0.7)] ${
        action.accent ? "ring-1 ring-secondary/40" : ""
      }`}
    >
      <span className="flex size-11 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40 transition-transform duration-300 group-hover:scale-110">
        {action.icon}
      </span>
      <h3 className="mt-4 flex w-full items-center justify-between font-semibold tracking-tight">
        {action.title}
        <ChevronRight className="size-4 text-muted-foreground transition-transform duration-300 group-hover:translate-x-1 group-hover:text-secondary" />
      </h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
        {action.desc}
      </p>
    </button>
  )
}
