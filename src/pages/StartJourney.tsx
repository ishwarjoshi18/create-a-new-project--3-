import { useEffect, useMemo, useState } from "react"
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
  Brain,
  Route as RouteIcon,
  ShieldCheck,
  CloudSun,
  Sparkles,
  ArrowLeft,
} from "lucide-react"
import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { ErrorState, PageLoader } from "@/components/sheild/states"
import { AiRiskCard } from "@/components/sheild/ai-risk-card"
import { AddressInput } from "@/components/sheild/address-input"
import { MapView, MapLegend, pointMarker } from "@/components/sheild/map-view"
import { RiskBadge, riskTone } from "@/components/sheild/journey-panels"
import { AiCard } from "@/components/sheild/ai-card"
import { useToast } from "@/components/sheild/toast"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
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

  // Real places the user has travelled to, used as autocomplete suggestions.
  const { data: historyData } = useAsync(
    () => (user ? api.getJourneyHistory(user.sheildId) : Promise.resolve(null)),
    { enabled: ready && !!user },
  )

  const recentPlaces = useMemo(() => {
    const journeys = historyData?.journeys ?? []
    const seen = new Set<string>()
    const places: string[] = []
    for (const j of journeys) {
      const address = j.destination?.address
      if (address && !seen.has(address)) {
        seen.add(address)
        places.push(address)
      }
    }
    return places
  }, [historyData])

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

  // Hoisted above the early return so hook order stays stable.
  const markers = useMemo(
    () =>
      [
        pointMarker(resolved?.start, "start", "Start"),
        pointMarker(resolved?.end, "destination", "Destination"),
      ].filter(Boolean) as NonNullable<ReturnType<typeof pointMarker>>[],
    [resolved],
  )

  if (!ready) return <PageLoader />


  // Safety is the direct complement of the AI risk score (both 0-100).
  const safetyScore =
    analysis != null ? Math.max(0, Math.min(100, 100 - analysis.riskScore)) : null

  const tone = riskTone(analysis?.riskLevel)

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-10 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-7xl">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
                <Navigation className="size-5 text-secondary" />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Plan a safe journey
                </h1>
                <p className="text-sm text-muted-foreground">
                  SHEild checks the route before you take a step.
                </p>
              </div>
            </div>
          </header>

          <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
            {/* Map */}
            <div className="order-1 overflow-hidden rounded-2xl glass">
              <div className="h-[38vh] min-h-[280px] w-full sm:h-[45vh] lg:h-[calc(100vh-13rem)]">
                <MapView markers={markers} className="h-full w-full" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5">
                <MapLegend kinds={["start", "destination"]} />
                <span className="text-[0.7rem] text-muted-foreground">
                  {markers.length === 2
                    ? "Straight-line preview · full route appears once you start"
                    : "Enter a destination to preview the route"}
                </span>
              </div>
            </div>

            {/* Panel */}
            <div className="order-2 space-y-4">
              {(stage === "form" || stage === "analyzing") && (
                <form onSubmit={analyzeRoute} className="rounded-2xl glass p-5">
                  {error && (
                    <div className="mb-4">
                      <ErrorState message={error} />
                    </div>
                  )}

                  <AddressInput
                    label="Starting point"
                    icon={<MapPin className="size-4 shrink-0 text-secondary" />}
                    value={origin}
                    onChange={setOrigin}
                    placeholder="Current location, or type a place"
                    disabled={stage === "analyzing"}
                    onUseCurrentLocation={useMyLocation}
                    locating={locating}
                  />

                  <div className="mt-4">
                    <AddressInput
                      label="Destination"
                      icon={<Flag className="size-4 shrink-0 text-secondary" />}
                      value={destination}
                      onChange={setDestination}
                      placeholder="e.g. Hauz Khas, Delhi"
                      recents={recentPlaces}
                      disabled={stage === "analyzing"}
                    />
                  </div>

                  <div className="mt-4">
                    <span className="mb-1.5 block text-sm font-medium text-foreground">
                      Travel mode
                    </span>
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-7 lg:grid-cols-4">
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
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {stage === "analyzing" ? (
                      <>
                        <Radar className="size-4 animate-spin" />
                        {statusText || "Analyzing…"}
                      </>
                    ) : (
                      <>
                        <Brain className="size-4" />
                        Analyze safety
                      </>
                    )}
                  </button>
                </form>
              )}

              {stage === "form" && <AiCard context="journey" />}

              {stage === "analyzed" && analysis && resolved && (
                <div className="animate-pop-in space-y-4">
                  {/* Route summary */}
                  <div className="rounded-2xl glass p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Route summary
                      </h2>
                      <RiskBadge risk={analysis.riskLevel} />
                    </div>

                    <div className="mt-4 space-y-2.5">
                      <RoutePoint
                        icon={<MapPin className="size-4 text-secondary" />}
                        label="From"
                        value={resolved.start.address}
                      />
                      <RoutePoint
                        icon={<Flag className="size-4 text-secondary" />}
                        label="To"
                        value={resolved.end.address}
                      />
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2.5">
                      <Tile
                        icon={<ShieldCheck className="size-3.5" />}
                        label="Safety score"
                        value={safetyScore != null ? `${safetyScore}/100` : "—"}
                        valueClass={tone.text}
                      />
                      <Tile
                        icon={<RouteIcon className="size-3.5" />}
                        label="Distance"
                        value={
                          analysis.distanceMeters > 0
                            ? formatDistance(analysis.distanceMeters)
                            : "—"
                        }
                      />
                      <Tile
                        icon={<CloudSun className="size-3.5" />}
                        label="Weather"
                        value={
                          analysis.weather
                            ? `${analysis.weather.description}${
                                analysis.weather.temperatureC != null
                                  ? ` · ${Math.round(analysis.weather.temperatureC)}°C`
                                  : ""
                              }`
                            : "Unavailable"
                        }
                      />
                      <Tile
                        icon={<Sparkles className="size-3.5" />}
                        label="Confidence"
                        value={`${Math.round(analysis.confidence)}%`}
                      />
                    </div>

                    <p className="mt-3 text-[0.7rem] text-muted-foreground">
                      Estimated travel time is calculated from live directions
                      once the journey starts.
                    </p>
                  </div>

                  {/* AI risk analysis */}
                  <AiRiskCard analysis={analysis} />

                  {error && <ErrorState message={error} />}

                  <button
                    type="button"
                    onClick={startJourney}
                    disabled={starting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3.5 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {starting ? (
                      <>
                        <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                        Starting journey…
                      </>
                    ) : (
                      <>
                        Start journey
                        <ArrowRight className="size-4" />
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStage("form")
                      setAnalysis(null)
                      setError("")
                    }}
                    disabled={starting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:opacity-60"
                  >
                    <ArrowLeft className="size-4" />
                    Change details
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

function RoutePoint({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[0.65rem] uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className="block text-sm font-medium text-foreground">{value}</span>
      </span>
    </div>
  )
}

function Tile({
  icon,
  label,
  value,
  valueClass,
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueClass?: string
}) {
  return (
    <div className="rounded-xl border border-border bg-input/25 p-3">
      <span className="flex items-center gap-1.5 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      <span
        className={`mt-1 block text-sm font-semibold text-foreground ${valueClass ?? ""}`}
      >
        {value}
      </span>
    </div>
  )
}
