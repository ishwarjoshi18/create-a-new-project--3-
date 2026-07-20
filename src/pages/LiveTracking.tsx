import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Radar,
  MapPin,
  Flag,
  Route as RouteIcon,
  Clock,
  Users,
  Phone,
  Mic,
  ShieldCheck,
  CheckCircle2,
  Siren,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import { VoiceTrigger } from "@/components/sheild/voice-trigger"
import {
  EmptyState,
  ErrorState,
  PageLoader,
  CardSkeleton,
} from "@/components/sheild/states"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { TravelModeBadge } from "@/components/sheild/travel-mode"
import {
  distanceBetween,
  formatDistance,
  getCurrentLocation,
} from "@/lib/geo"
import type { Journey } from "@/lib/types"

// How often the device pushes its position to the backend.
const LOCATION_INTERVAL_MS = 30000

export default function LiveTrackingPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()

  const [completing, setCompleting] = useState(false)
  const [actionError, setActionError] = useState("")
  const [lastSync, setLastSync] = useState<Date | null>(null)

  const {
    data: journey,
    loading,
    error,
    reload,
    setData: setJourney,
  } = useAsync<Journey | null>(async () => {
    if (!user) return null
    try {
      const { journey: active } = await api.getCurrentJourney(user.sheildId)
      return active
    } catch (err) {
      // No active journey is a normal state, not an error.
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  }, { enabled: ready && !!user })

  // Real guardian circle, so the user can call them from here.
  const { data: guardianData } = useAsync(() => api.getGuardians(), {
    enabled: ready,
  })

  const guardians = guardianData?.guardians ?? []

  // ==========================================
  // Live location push
  // ==========================================

  const journeyId = journey?._id
  const pushingRef = useRef(false)

  const pushLocation = useCallback(async () => {
    if (!journeyId || pushingRef.current) return
    pushingRef.current = true
    try {
      const point = await getCurrentLocation()
      const { currentLocation } = await api.updateLocation({
        journeyId,
        currentLocation: point,
      })
      setJourney((prev) => (prev ? { ...prev, currentLocation } : prev))
      setLastSync(new Date())
    } catch {
      // A failed ping is not worth interrupting the user for; the next
      // interval will retry.
    } finally {
      pushingRef.current = false
    }
  }, [journeyId, setJourney])

  useEffect(() => {
    if (!journeyId) return
    void pushLocation()
    const id = setInterval(() => void pushLocation(), LOCATION_INTERVAL_MS)
    return () => clearInterval(id)
  }, [journeyId, pushLocation])

  // ==========================================
  // Actions
  // ==========================================

  async function completeJourney() {
    if (!journey) return
    setCompleting(true)
    setActionError("")
    try {
      await api.confirmSafeArrival(journey._id)
      navigate("/safe-arrival")
    } catch (err) {
      setActionError(toErrorMessage(err))
      setCompleting(false)
    }
  }

  if (!ready) return <PageLoader />

  // Real progress: how much of the start->destination distance is covered.
  const totalMeters = journey
    ? distanceBetween(journey.startLocation, journey.destination)
    : null
  const remainingMeters = journey
    ? distanceBetween(journey.currentLocation, journey.destination)
    : null

  const progress =
    totalMeters && remainingMeters != null && totalMeters > 0
      ? Math.max(0, Math.min(100, Math.round((1 - remainingMeters / totalMeters) * 100)))
      : 0

  const emergency = journey?.status === "Emergency"

  return (
    <AppPage
      title="Journey Support"
      subtitle="SHEild is watching over you in real time. Help is one tap away."
      icon={<Radar className="size-6 text-secondary" />}
    >
      {loading && !journey ? (
        <div className="space-y-5">
          <CardSkeleton className="h-56" />
          <CardSkeleton className="h-40" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !journey ? (
        <div className="space-y-4">
          <EmptyState
            icon={<Radar className="size-5 text-secondary" />}
            title="No active journey"
            desc="Start a journey to share your live location with your guardian circle."
          />
          <button
            type="button"
            onClick={() => navigate("/start-journey")}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
          >
            Start a Journey
          </button>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="w-full rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            Back to Dashboard
          </button>
        </div>
      ) : (
        <div className="animate-pop-in space-y-5">
          {/* Live status */}
          <div className="rounded-2xl glass p-6">
            <div className="flex items-center justify-between gap-3">
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
                  emergency
                    ? "bg-rose-500/10 text-rose-300 ring-rose-500/40"
                    : "bg-secondary/10 text-secondary ring-secondary/40"
                }`}
              >
                <span className="relative flex size-2">
                  <span
                    className={`absolute inline-flex size-full animate-ping rounded-full ${
                      emergency ? "bg-rose-400/70" : "bg-secondary/70"
                    }`}
                  />
                  <span
                    className={`relative inline-flex size-2 rounded-full ${
                      emergency ? "bg-rose-400" : "bg-secondary"
                    }`}
                  />
                </span>
                {emergency ? "Emergency active" : "Live tracking active"}
              </span>
              <div className="flex items-center gap-2">
                <TravelModeBadge mode={journey.travelMode} />
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-secondary ring-1 ring-primary/40">
                  <RouteIcon className="size-3.5" />
                  Risk {journey.riskLevel}
                </span>
              </div>
            </div>

            <div className="mt-5 space-y-2 text-sm">
              <p className="flex items-center gap-2 text-foreground">
                <MapPin className="size-4 shrink-0 text-secondary" />
                <span className="line-clamp-1">
                  {journey.startLocation?.address}
                </span>
              </p>
              <p className="flex items-center gap-2 text-foreground">
                <Flag className="size-4 shrink-0 text-secondary" />
                <span className="line-clamp-1">
                  {journey.destination?.address}
                </span>
              </p>
            </div>

            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                <span>Journey progress</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,#A855F7,#EC4899)] transition-all duration-700"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {remainingMeters != null && (
                  <span className="inline-flex items-center gap-1">
                    <Flag className="size-3.5 text-secondary" />
                    {formatDistance(remainingMeters)} to go
                  </span>
                )}
                {journey.estimatedDuration && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5 text-secondary" />
                    {journey.estimatedDuration}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Radar className="size-3.5 text-secondary" />
                  {lastSync
                    ? `Synced ${lastSync.toLocaleTimeString()}`
                    : "Syncing location…"}
                </span>
              </div>
            </div>
          </div>

          {/* Guardian support */}
          <section>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <Users className="size-4 text-secondary" />
              Guardian support
            </h2>
            {guardians.length > 0 ? (
              <div className="space-y-3">
                {guardians.map((g) => (
                  <div
                    key={g._id}
                    className="flex items-center gap-3 rounded-2xl glass p-4"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-secondary ring-1 ring-primary/40">
                      {g.guardianName.charAt(0)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium tracking-tight">
                        {g.guardianName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {g.relation} · sharing live location
                      </p>
                    </div>
                    <a
                      href={`tel:${g.phone}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/40 bg-secondary/5 px-3 py-1.5 text-xs font-medium text-secondary transition-colors hover:bg-secondary/15"
                    >
                      <Phone className="size-3.5" />
                      Call
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Users className="size-5 text-secondary" />}
                title="No guardians in your circle"
                desc="Add the people you trust in Guardian Circle so they're alerted and callable during a journey."
              />
            )}
          </section>

          {/* Voice support */}
          <section className="rounded-2xl glass p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <Mic className="size-4 text-secondary" />
              Voice support
            </h2>
            <VoiceTrigger compact />
          </section>

          {actionError && <ErrorState message={actionError} />}

          {/* Actions */}
          <button
            type="button"
            onClick={completeJourney}
            disabled={completing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {completing ? (
              <>
                <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                Confirming arrival…
              </>
            ) : (
              <>
                <CheckCircle2 className="size-4" />
                Complete Journey
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => navigate("/sos")}
            disabled={emergency}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-5 py-3 text-sm font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-60"
          >
            {emergency ? (
              <>
                <Siren className="size-4" />
                SOS already triggered
              </>
            ) : (
              <>
                <ShieldCheck className="size-4" />
                Trigger Emergency SOS
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="w-full rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            Back to Dashboard
          </button>
        </div>
      )}
    </AppPage>
  )
}
