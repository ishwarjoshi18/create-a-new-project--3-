import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Navigation,
  MapPin,
  Flag,
  Radar,
  Footprints,
  Car,
  CarFront,
  CarTaxiFront,
  TrainFront,
  Bus,
  Bike,
  ArrowRight,
  Mic,
  LocateFixed,
  Brain,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import { VoiceTrigger } from "@/components/sheild/voice-trigger"
import { ErrorState, PageLoader } from "@/components/sheild/states"
import { AiRiskCard } from "@/components/sheild/ai-risk-card"
import { useToast } from "@/components/sheild/toast"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import { useRequireAuth } from "@/lib/hooks"
import {
  LocationError,
  formatDistance,
  getCurrentLocation,
  resolveLocation,
} from "@/lib/geo"
import type { JourneyRiskAnalysis, LocationPoint, TravelMode } from "@/lib/types"

type Stage = "form" | "analyzing" | "analyzed"

const TRAVEL_MODE_OPTIONS: { mode: TravelMode; icon: React.ReactNode }[] = [
  { mode: "Walk", icon: <Footprints className="size-4" /> },
  { mode: "Bike", icon: <Bike className="size-4" /> },
  { mode: "Car", icon: <Car className="size-4" /> },
  { mode: "Cab", icon: <CarTaxiFront className="size-4" /> },
  { mode: "Auto", icon: <CarFront className="size-4" /> },
  { mode: "Bus", icon: <Bus className="size-4" /> },
  { mode: "Metro", icon: <TrainFront className="size-4" /> },
]

export default function JourneyPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()
  const toast = useToast()

  const [origin, setOrigin] = useState("")
  const [destination, setDestination] = useState("")
  const [travelMode, setTravelMode] = useState<TravelMode>("Walk")
  const [stage, setStage] = useState<Stage>("form")
  const [analysis, setAnalysis] = useState<JourneyRiskAnalysis | null>(null)
  const [resolved, setResolved] = useState<{
    start: LocationPoint
    end: LocationPoint
  } | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState("")
  const [locating, setLocating] = useState(false)
  const [statusText, setStatusText] = useState("")

  // An existing journey means tracking, not planning a new one.
  useEffect(() => {
    if (!ready || !user) return

    api
      .getCurrentJourney(user.sheildId)
      .then(({ journey }) => {
        if (journey) navigate("/live-tracking", { replace: true })
      })
      .catch(() => {
        /* 404 = no active journey, the normal case here */
      })
  }, [ready, user, navigate])

  async function useMyLocation() {
    setLocating(true)
    setError("")
    try {
      const point = await getCurrentLocation()
      setOrigin(point.address)
    } catch (err) {
      setError(
        err instanceof LocationError
          ? err.message
          : "Couldn't get your location. Please type it instead.",
      )
    } finally {
      setLocating(false)
    }
  }

  // Prevention before protection: assess the risk BEFORE any journey exists.
  async function analyzeRoute(e: React.FormEvent) {
    e.preventDefault()
    if (!destination.trim() || !user) return

    setStage("analyzing")
    setError("")

    try {
      setStatusText("Finding your locations…")

      const start = await resolveLocation(origin, { allowDeviceFallback: true })
      const end = await resolveLocation(destination)

      setResolved({ start, end })
      setStatusText("Analyzing safety…")

      const { analysis: result } = await api.analyzeJourneyRisk({
        startLocation: start,
        destination: end,
        travelMode,
      })

      setAnalysis(result)
      setStage("analyzed")
    } catch (err) {
      setError(toErrorMessage(err))
      setStage("form")
    } finally {
      setStatusText("")
    }
  }

  // Only now is the journey actually created.
  async function startJourney() {
    if (!user || !resolved) return

    setStarting(true)
    setError("")

    try {
      await api.startJourney({
        sheildId: user.sheildId,
        startLocation: resolved.start,
        destination: resolved.end,
        travelMode,
      })
      toast.success("Journey started — your guardians are watching over you")
      navigate("/live-tracking")
    } catch (err) {
      if (err instanceof ApiError && /already has an active/i.test(err.message)) {
        navigate("/live-tracking")
        return
      }
      setError(toErrorMessage(err))
      setStarting(false)
    }
  }

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title="Start Safe Journey"
      subtitle="Plan your route and let SHEild watch over every step."
      icon={<Navigation className="size-6 text-secondary" />}
    >
      {(stage === "form" || stage === "analyzing") && (
        <form onSubmit={analyzeRoute} className="rounded-2xl glass p-6">
          {error && (
            <div className="mb-4">
              <ErrorState message={error} />
            </div>
          )}

          <Field
            label="Current location"
            icon={<MapPin className="size-4 text-secondary" />}
            value={origin}
            onChange={setOrigin}
            placeholder="e.g. Connaught Place, Delhi"
            disabled={stage === "analyzing"}
          />
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locating || stage === "analyzing"}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-secondary transition-colors hover:text-foreground disabled:opacity-60"
          >
            {locating ? (
              <span className="size-3.5 animate-spin rounded-full border-2 border-secondary/40 border-t-secondary" />
            ) : (
              <LocateFixed className="size-3.5" />
            )}
            {locating ? "Locating…" : "Use my current location"}
          </button>

          <div className="mt-4">
            <Field
              label="Destination"
              icon={<Flag className="size-4 text-secondary" />}
              value={destination}
              onChange={setDestination}
              placeholder="e.g. Hauz Khas, Delhi"
              disabled={stage === "analyzing"}
            />
          </div>

          <div className="mt-4">
            <span className="mb-1.5 block text-sm font-medium text-foreground">
              Travel mode
            </span>
            <div className="grid grid-cols-4 gap-2">
              {TRAVEL_MODE_OPTIONS.map(({ mode, icon }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTravelMode(mode)}
                  disabled={stage === "analyzing"}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-medium transition-all duration-300 disabled:opacity-60 ${
                    travelMode === mode
                      ? "border-secondary/60 bg-secondary/15 text-secondary"
                      : "border-border bg-input/40 text-muted-foreground hover:border-secondary/40 hover:text-foreground"
                  }`}
                >
                  {icon}
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={stage === "analyzing" || !destination.trim()}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {stage === "analyzing" ? (
              <>
                <Radar className="size-4 animate-spin" />
                {statusText || "Analyzing…"}
              </>
            ) : (
              <>
                <Brain className="size-4" />
                Analyze Safety
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="mt-3 w-full rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            Back to Dashboard
          </button>
        </form>
      )}

      {stage === "analyzed" && analysis && resolved && (
        <div className="animate-pop-in space-y-5">
          {/* Route summary */}
          <div className="rounded-2xl glass p-5 text-sm">
            <p className="flex items-start gap-2 font-medium text-foreground">
              <MapPin className="mt-0.5 size-4 shrink-0 text-secondary" />
              <span className="line-clamp-1">{resolved.start.address}</span>
            </p>
            <p className="mt-2 flex items-start gap-2 font-medium text-foreground">
              <Flag className="mt-0.5 size-4 shrink-0 text-secondary" />
              <span className="line-clamp-1">{resolved.end.address}</span>
            </p>
            {analysis.distanceMeters > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                Approximately {formatDistance(analysis.distanceMeters)} in a
                straight line.
              </p>
            )}
          </div>

          {/* AI risk analysis */}
          <AiRiskCard analysis={analysis} />

          <button
            type="button"
            onClick={startJourney}
            disabled={starting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {starting ? (
              <>
                <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                Starting journey…
              </>
            ) : (
              <>
                Start Journey
                <ArrowRight className="size-4" />
              </>
            )}
          </button>

          {error && <ErrorState message={error} />}

          {/* Voice trigger */}
          <section className="rounded-2xl glass p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <Mic className="size-4 text-secondary" />
              Voice trigger
            </h2>
            <VoiceTrigger compact />
          </section>

          <button
            type="button"
            onClick={() => {
              setStage("form")
              setAnalysis(null)
              setError("")
            }}
            disabled={starting}
            className="w-full rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:opacity-60"
          >
            Change journey details
          </button>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="w-full rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
          >
            Back to Dashboard
          </button>
        </div>
      )}
    </AppPage>
  )
}

function Field({
  label,
  icon,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  label: string
  icon: React.ReactNode
  value: string
  onChange: (v: string) => void
  placeholder: string
  disabled?: boolean
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-foreground">{label}</span>
      <span className="flex items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5 transition-colors focus-within:border-secondary/60">
        {icon}
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />
      </span>
    </label>
  )
}
