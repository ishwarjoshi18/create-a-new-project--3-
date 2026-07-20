import { useNavigate } from "react-router-dom"
import {
  CheckCircle2,
  MapPin,
  Users,
  BellRing,
  Navigation,
  Home,
  ShieldCheck,
  Flame,
  Award,
  Brain,
  Lightbulb,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { api } from "@/lib/api"
import { saveUser } from "@/lib/auth"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import type { AiJourneySummary, Journey, User } from "@/lib/types"

type ArrivalData = {
  journey: Journey | null
  user: User
  summary: AiJourneySummary | null
}

export default function SafeArrivalPage() {
  const navigate = useNavigate()
  const { user: cachedUser, ready } = useRequireAuth()

  const { data, loading, error, reload } = useAsync<ArrivalData>(async () => {
    const { user } = await api.getProfile()
    saveUser(user)

    // History is newest-first, so the most recent completed journey is the
    // one that was just finished.
    const { journeys } = await api.getJourneyHistory(user.sheildId)
    const latest = journeys.find((j) => j.status === "Completed") ?? null

    // The AI debrief is a bonus: if it fails, the arrival screen still works.
    const summary = latest
      ? await api
          .getJourneySummary(latest._id)
          .then((r) => r.summary)
          .catch(() => null)
      : null

    return { journey: latest, user, summary }
  }, { enabled: ready })

  if (!ready) return <PageLoader />

  const journey = data?.journey
  const user = data?.user ?? cachedUser
  const destination = journey?.destination?.address || "your destination"
  const guardianCount = journey?.guardianIds?.length ?? 0

  return (
    <AppPage
      title="Safe Arrival"
      subtitle="Your journey is complete and your guardians know you're safe."
      icon={<CheckCircle2 className="size-6 text-secondary" />}
    >
      <div className="animate-pop-in space-y-4">
        <div className="rounded-2xl glass p-8 text-center">
          <span className="relative mx-auto flex size-20 items-center justify-center rounded-full bg-primary/15 ring-1 ring-primary/40">
            <span className="absolute size-20 animate-ping rounded-full bg-secondary/20" />
            <CheckCircle2 className="size-10 text-secondary" />
          </span>
          <h2 className="mt-6 text-2xl font-semibold tracking-tight">
            Journey Completed
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            You&apos;ve safely reached{" "}
            <span className="font-medium text-foreground">{destination}</span>.
          </p>
        </div>

        {error && <ErrorState message={error} onRetry={reload} />}

        {loading && !data ? (
          <CardSkeleton className="h-40" />
        ) : (
          <>
            {/* Safety rewards earned */}
            {user && (
              <div className="grid gap-3 sm:grid-cols-3">
                <RewardTile
                  icon={<ShieldCheck className="size-4 text-secondary" />}
                  value={String(user.trustScore ?? 0)}
                  label="Trust score"
                />
                <RewardTile
                  icon={<Flame className="size-4 text-secondary" />}
                  value={String(user.safetyStreak ?? 0)}
                  label="Safe streak"
                />
                <RewardTile
                  icon={<Award className="size-4 text-secondary" />}
                  value={user.safetyLevel ?? "Beginner"}
                  label="Safety level"
                />
              </div>
            )}

            {/* AI journey summary */}
            {data?.summary && (
              <div className="rounded-2xl glass p-6">
                <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Brain className="size-4 text-secondary" />
                  Journey summary
                </span>

                <p className="mt-3 text-pretty font-medium tracking-tight">
                  {data.summary.headline}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <SummaryStat label="Distance" value={data.summary.distance} />
                  <SummaryStat label="Duration" value={data.summary.duration} />
                  <SummaryStat label="Risk" value={data.summary.risk} />
                  <SummaryStat
                    label="Travel mode"
                    value={data.summary.travelMode || "—"}
                  />
                </div>

                {data.summary.good.length > 0 && (
                  <section className="mt-5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      What went well
                    </h3>
                    <ul className="mt-2 space-y-1.5">
                      {data.summary.good.map((g) => (
                        <li key={g} className="flex items-start gap-2 text-sm">
                          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-secondary" />
                          <span className="text-foreground">{g}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {data.summary.suggestions.length > 0 && (
                  <section className="mt-5 rounded-xl border border-secondary/30 bg-secondary/5 p-4">
                    <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-secondary">
                      <Lightbulb className="size-3.5" />
                      Suggestions
                    </h3>
                    <ul className="mt-2.5 space-y-1.5">
                      {data.summary.suggestions.map((s) => (
                        <li key={s} className="flex items-start gap-2 text-sm">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-secondary" />
                          <span className="text-foreground">{s}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}

            <div className="space-y-3">
              <Confirmation
                icon={<MapPin className="size-4 text-secondary" />}
                title="Arrival confirmed"
                desc={
                  journey
                    ? `Trip of ${formatDistance(journey.distanceMeters)} completed in ${formatDuration(journey.durationSeconds)}.`
                    : "Your live location was verified at the destination."
                }
              />
              <Confirmation
                icon={<Users className="size-4 text-secondary" />}
                title={`${guardianCount} guardian${guardianCount === 1 ? "" : "s"} notified`}
                desc="Your guardian circle received a safe-arrival alert."
              />
              <Confirmation
                icon={<BellRing className="size-4 text-secondary" />}
                title="Tracking stopped"
                desc="Location sharing for this journey has ended."
              />
            </div>
          </>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
          >
            <Home className="size-4 text-secondary" />
            Back to Dashboard
          </button>
          <button
            type="button"
            onClick={() => navigate("/start-journey")}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform duration-300 hover:scale-[1.02]"
          >
            <Navigation className="size-4" />
            Start New Journey
          </button>
        </div>
      </div>
    </AppPage>
  )
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 line-clamp-1 font-semibold tracking-tight">{value}</p>
    </div>
  )
}

function RewardTile({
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
      <p className="mt-3 text-lg font-semibold tracking-tight">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function Confirmation({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode
  title: string
  desc: string
}) {
  return (
    <div className="flex items-start gap-3 rounded-2xl glass p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
        {icon}
      </span>
      <div>
        <p className="font-medium tracking-tight">{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
          {desc}
        </p>
      </div>
    </div>
  )
}
