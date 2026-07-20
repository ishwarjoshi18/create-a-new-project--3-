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
import { formatDistance, formatDuration } from "@/lib/geo"
import type { Journey } from "@/lib/types"

const STATUS_TONE: Record<string, string> = {
  Completed: "bg-secondary/10 text-secondary ring-secondary/40",
  Emergency: "bg-rose-500/10 text-rose-300 ring-rose-500/40",
  Active: "bg-primary/15 text-secondary ring-primary/40",
  Pending: "bg-muted/40 text-muted-foreground ring-border",
  Cancelled: "bg-muted/40 text-muted-foreground ring-border",
}

export default function HistoryPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()

  const { data, loading, error, reload } = useAsync(async () => {
    if (!user) return null
    return api.getJourneyHistory(user.sheildId)
  }, { enabled: ready && !!user })

  if (!ready) return <PageLoader />

  const journeys = data?.journeys ?? []

  return (
    <AppPage
      title="Journey History"
      subtitle="Every journey you've taken with SHEild watching over you."
      icon={<HistoryIcon className="size-6 text-secondary" />}
    >
      {loading && !data ? (
        <div className="space-y-3">
          <CardSkeleton className="h-32" />
          <CardSkeleton className="h-32" />
          <CardSkeleton className="h-32" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : journeys.length === 0 ? (
        <div className="space-y-4">
          <EmptyState
            icon={<HistoryIcon className="size-5 text-secondary" />}
            title="No journeys yet"
            desc="Once you complete your first journey it will appear here with its route, distance and safety details."
          />
          <button
            type="button"
            onClick={() => navigate("/start-journey")}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
          >
            <Navigation className="size-4" />
            Start your first journey
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">
              {data?.totalJourneys ?? journeys.length}
            </span>{" "}
            journey{(data?.totalJourneys ?? journeys.length) === 1 ? "" : "s"} recorded
          </p>

          <div className="space-y-3">
            {journeys.map((journey) => (
              <JourneyCard key={journey._id} journey={journey} />
            ))}
          </div>
        </div>
      )}
    </AppPage>
  )
}

function JourneyCard({ journey }: { journey: Journey }) {
  const started = new Date(journey.startedAt || journey.createdAt)

  return (
    <div className="rounded-2xl glass p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {started.toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}{" "}
          · {started.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
        </span>
        <div className="flex items-center gap-2">
          {journey.hadEmergency && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-medium text-rose-300 ring-1 ring-rose-500/40">
              <Siren className="size-3" />
              SOS
            </span>
          )}
          {journey.safeArrivalConfirmed && (
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary/10 px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary/40">
              <CheckCircle2 className="size-3" />
              Safe arrival
            </span>
          )}
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
              STATUS_TONE[journey.status] ?? STATUS_TONE.Pending
            }`}
          >
            {journey.status}
          </span>
        </div>
      </div>

      <div className="mt-3 space-y-1.5 text-sm">
        <p className="flex items-center gap-2 text-foreground">
          <MapPin className="size-4 shrink-0 text-secondary" />
          <span className="line-clamp-1">
            {journey.startLocation?.address || "Unknown start"}
          </span>
        </p>
        <p className="flex items-center gap-2 text-foreground">
          <Flag className="size-4 shrink-0 text-secondary" />
          <span className="line-clamp-1">
            {journey.destination?.address || "Unknown destination"}
          </span>
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        {journey.travelMode && (
          <span className="inline-flex items-center gap-1">
            <TravelModeIcon mode={journey.travelMode} className="size-3.5 text-secondary" />
            {journey.travelMode}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <Navigation className="size-3.5 text-secondary" />
          {journey.routeDistance || formatDistance(journey.distanceMeters)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3.5 text-secondary" />
          {formatDuration(journey.durationSeconds)}
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="size-3.5 text-secondary" />
          Safety {journey.safetyScore} · {journey.riskLevel}
        </span>
      </div>
    </div>
  )
}
