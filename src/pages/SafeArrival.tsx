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
  ClipboardList,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { api } from "@/lib/api"
import { saveUser } from "@/lib/auth"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import { useTranslation } from "@/src/i18n/useTranslation"
import type { AiJourneySummary, Journey, User } from "@/lib/types"

type ArrivalData = {
  journey: Journey | null
  user: User
  summary: AiJourneySummary | null
}

export default function SafeArrivalPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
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
  const destination =
    journey?.destination?.address || t("safeArrival.destinationFallback")
  const guardianCount = journey?.guardianIds?.length ?? 0

  return (
    <AppPage
      title={t("safeArrival.title")}
      subtitle={t("safeArrival.subtitle")}
      icon={<CheckCircle2 className="size-6 text-secondary" />}
    >
      <div className="animate-pop-in space-y-4">
        <div className="rounded-2xl glass p-8 text-center">
          <span className="relative mx-auto flex size-20 items-center justify-center rounded-full bg-primary/15 ring-1 ring-primary/40">
            <span className="absolute size-20 animate-ping rounded-full bg-secondary/20" />
            <CheckCircle2 className="size-10 text-secondary" />
          </span>
          <h2 className="mt-6 text-2xl font-semibold tracking-tight">
            {t("safeArrival.journeyCompleted")}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("safeArrival.reachedDestination", { destination })}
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
                  label={t("safeArrival.trustScore")}
                />
                <RewardTile
                  icon={<Flame className="size-4 text-secondary" />}
                  value={String(user.safetyStreak ?? 0)}
                  label={t("safeArrival.safeStreak")}
                />
                <RewardTile
                  icon={<Award className="size-4 text-secondary" />}
                  value={user.safetyLevel ?? t("safeArrival.levelBeginner")}
                  label={t("safeArrival.safetyLevel")}
                />
              </div>
            )}

            {/* AI journey summary */}
            {data?.summary && (
              <div className="rounded-2xl glass p-6">
                <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Brain className="size-4 text-secondary" />
                  {t("safeArrival.journeySummary")}
                </span>

                <p className="mt-3 text-pretty font-medium tracking-tight">
                  {data.summary.headline}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <SummaryStat label={t("journeyLabels.distance")} value={data.summary.distance} />
                  <SummaryStat label={t("journeyLabels.duration")} value={data.summary.duration} />
                  <SummaryStat label={t("journeyLabels.risk")} value={data.summary.risk} />
                  <SummaryStat
                    label={t("journeyLabels.travelMode")}
                    value={data.summary.travelMode || "—"}
                  />
                </div>

                {data.summary.good.length > 0 && (
                  <section className="mt-5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("safeArrival.whatWentWell")}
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
                      {t("safeArrival.suggestions")}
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
                title={t("safeArrival.arrivalConfirmed")}
                desc={
                  journey
                    ? t("safeArrival.tripCompleted", {
                        distance: formatDistance(journey.distanceMeters),
                        duration: formatDuration(journey.durationSeconds),
                      })
                    : t("safeArrival.liveLocationVerified")
                }
              />
              <Confirmation
                icon={<Users className="size-4 text-secondary" />}
                title={
                  guardianCount === 1
                    ? t("safeArrival.guardianNotified", { count: guardianCount })
                    : t("safeArrival.guardiansNotified", { count: guardianCount })
                }
                desc={t("safeArrival.guardianAlertReceived")}
              />
              <Confirmation
                icon={<BellRing className="size-4 text-secondary" />}
                title={t("safeArrival.trackingStopped")}
                desc={t("safeArrival.trackingStoppedDesc")}
              />
            </div>
          </>
        )}

        {/* The full debrief: statistics, timeline, insights and the printable
            report. Only offered once the journey it belongs to is known. */}
        {journey && (
          <button
            type="button"
            onClick={() => navigate(`/journey/${journey._id}/summary`)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/10 px-5 py-3 text-sm font-medium text-secondary transition-colors hover:bg-secondary/20"
          >
            <ClipboardList className="size-4" />
            {t("safeArrival.viewFullSummary")}
          </button>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
          >
            <Home className="size-4 text-secondary" />
            {t("common.backToDashboard")}
          </button>
          <button
            type="button"
            onClick={() => navigate("/start-journey")}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform duration-300 hover:scale-[1.02]"
          >
            <Navigation className="size-4" />
            {t("safeArrival.startNewJourney")}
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
