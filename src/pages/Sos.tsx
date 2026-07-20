import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Siren, BellRing, MapPin, Users, CheckCircle2 } from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import {
  EmptyState,
  ErrorState,
  PageLoader,
  CardSkeleton,
} from "@/components/sheild/states"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { getCurrentLocation } from "@/lib/geo"
import type { Journey } from "@/lib/types"

type Step = { icon: React.ReactNode; label: string }

export default function SosPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()

  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [revealed, setRevealed] = useState(0)
  const [error, setError] = useState("")
  const [resolving, setResolving] = useState(false)

  const {
    data: journey,
    loading,
    error: loadError,
    reload,
    setData: setJourney,
  } = useAsync<Journey | null>(async () => {
    if (!user) return null
    try {
      const { journey: active } = await api.getCurrentJourney(user.sheildId)
      return active
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  }, { enabled: ready && !!user })

  // An SOS already raised on this journey means the alert screen, not the
  // trigger screen.
  useEffect(() => {
    if (journey?.status === "Emergency") setDone(true)
  }, [journey])

  const guardianCount = journey?.guardianIds?.length ?? user?.guardianIds?.length ?? 0

  const steps: Step[] = [
    { icon: <BellRing className="size-5 text-secondary" />, label: "Alert Sent" },
    { icon: <MapPin className="size-5 text-secondary" />, label: "Location Shared" },
    {
      icon: <Users className="size-5 text-secondary" />,
      label: `${guardianCount} Guardian${guardianCount === 1 ? "" : "s"} Notified`,
    },
  ]

  async function sendSos() {
    if (!journey) return

    setSending(true)
    setError("")
    setRevealed(0)

    try {
      // Push the freshest position first so guardians see where the alert
      // came from. A location failure must not block the SOS itself.
      try {
        const point = await getCurrentLocation()
        await api.updateLocation({
          journeyId: journey._id,
          currentLocation: point,
        })
        setRevealed(2)
      } catch {
        setRevealed(1)
      }

      await api.triggerSos(journey._id)

      setRevealed(steps.length)
      setJourney((prev) => (prev ? { ...prev, status: "Emergency", hadEmergency: true } : prev))
      setDone(true)
    } catch (err) {
      setError(toErrorMessage(err))
      setRevealed(0)
    } finally {
      setSending(false)
    }
  }

  // Resolving an emergency safely is recorded as a confirmed safe arrival.
  async function markSafe() {
    if (!journey) return
    setResolving(true)
    setError("")
    try {
      await api.confirmSafeArrival(journey._id)
      navigate("/safe-arrival")
    } catch (err) {
      setError(toErrorMessage(err))
      setResolving(false)
    }
  }

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title="Emergency SOS"
      subtitle="One tap alerts your guardian circle with your live location."
      icon={<Siren className="size-6 text-secondary" />}
    >
      {loading && !journey ? (
        <CardSkeleton className="h-80" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={reload} />
      ) : !journey ? (
        // SOS is attached to a journey on the backend; without one there is
        // nothing to raise an alert against.
        <div className="space-y-4">
          <EmptyState
            icon={<Siren className="size-5 text-secondary" />}
            title="No active journey to alert on"
            desc="SHEild raises an SOS against your live journey so guardians receive your route and location. Start a journey first."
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
      ) : !done ? (
        <div className="rounded-2xl glass p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Press and hold-free. Tap the button below to immediately notify everyone
            in your guardian circle.
          </p>

          <button
            type="button"
            onClick={sendSos}
            disabled={sending}
            className="group relative mx-auto mt-8 flex size-44 items-center justify-center rounded-full bg-[linear-gradient(140deg,#EC4899,#A855F7)] text-primary-foreground shadow-[0_0_50px_-8px_rgba(236,72,153,0.9)] transition-transform duration-300 hover:scale-105 disabled:cursor-not-allowed"
          >
            {!sending && (
              <span className="absolute inset-0 animate-ping rounded-full bg-secondary/30" />
            )}
            <span className="flex flex-col items-center gap-2">
              <Siren className={`size-10 ${sending ? "animate-pulse" : ""}`} />
              <span className="text-lg font-semibold tracking-wide">
                {sending ? "SENDING…" : "SEND SOS"}
              </span>
            </span>
          </button>

          {error && (
            <div className="mt-6 text-left">
              <ErrorState message={error} />
            </div>
          )}

          {sending && (
            <div className="mt-8 space-y-3 text-left">
              {steps.map((s, i) => (
                <div
                  key={s.label}
                  className={`flex items-center gap-3 rounded-xl px-4 py-3 transition-all duration-300 ${
                    i < revealed ? "glass animate-pop-in opacity-100" : "opacity-30"
                  }`}
                >
                  {i < revealed ? (
                    <CheckCircle2 className="size-5 text-secondary" />
                  ) : (
                    s.icon
                  )}
                  <span className="text-sm font-medium">{s.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="animate-pop-in space-y-4">
          <div className="rounded-2xl glass p-8 text-center">
            <span className="mx-auto flex size-20 items-center justify-center rounded-full bg-primary/15 ring-1 ring-primary/40">
              <CheckCircle2 className="size-10 text-secondary" />
            </span>
            <h2 className="mt-6 text-2xl font-semibold tracking-tight">
              Help is on the way
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Your guardians have your live location and are being kept updated.
            </p>
          </div>

          <div className="space-y-3">
            {steps.map((s) => (
              <div
                key={s.label}
                className="flex items-center gap-3 rounded-xl glass px-4 py-3"
              >
                <CheckCircle2 className="size-5 text-secondary" />
                <span className="text-sm font-medium">{s.label}</span>
              </div>
            ))}
          </div>

          {error && <ErrorState message={error} />}

          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={markSafe}
              disabled={resolving}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15 disabled:opacity-60"
            >
              {resolving ? (
                <span className="size-4 animate-spin rounded-full border-2 border-secondary/40 border-t-secondary" />
              ) : (
                <CheckCircle2 className="size-4 text-secondary" />
              )}
              I&apos;m safe now
            </button>
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="flex-1 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground transition-transform hover:scale-[1.02]"
            >
              Back to dashboard
            </button>
          </div>
        </div>
      )}
    </AppPage>
  )
}
