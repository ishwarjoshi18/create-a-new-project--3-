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
  Info,
} from "lucide-react"
import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { ErrorState, PageLoader } from "@/components/sheild/states"
import { AiRiskCard } from "@/components/sheild/ai-risk-card"
import { AddressInput } from "@/components/sheild/address-input"
import {
  MapView,
  MapLegend,
  pointMarker,
  type RouteLayer,
} from "@/components/sheild/map-view"
import {
  RouteCardRail,
  RouteComparisonSheet,
  RoutePreview,
} from "@/components/sheild/route-selection"
import {
  ROUTE_KIND_LABEL,
  rememberRouteChoice,
  scoreRoutes,
} from "@/lib/route-intel"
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
import type {
  Journey,
  JourneyRiskAnalysis,
  LocationPoint,
  TravelMode,
} from "@/lib/types"

// "routes" is the Google-Maps-style selection step. It can only run once a
// journey exists: alternativeRoutes come from POST /api/journey/start, which
// is the single endpoint that returns them — /api/ai/journey-risk analyses a
// straight line and returns no geometry at all.
type Stage = "form" | "analyzing" | "analyzed" | "finding" | "routes"

const TRAVEL_MODE_OPTIONS: { mode: TravelMode; icon: React.ReactNode; badge?: string }[] = [
  { mode: "Walk", icon: <Footprints className="size-4" /> },
  { mode: "Bike", icon: <Bike className="size-4" /> },
  { mode: "Car", icon: <Car className="size-4" /> },
  { mode: "Cab", icon: <CarTaxiFront className="size-4" /> },
  { mode: "Auto", icon: <CarFront className="size-4" /> },
  { mode: "Bus", icon: <Bus className="size-4" /> },
  // Metro has no exact-distance data source yet (unlike the other modes,
  // whose distance comes from the Directions API) — flagged here rather than
  // hidden, since the mode is still selectable.
  { mode: "Metro", icon: <TrainFront className="size-4" />, badge: "Coming soon" },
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
  const [journey, setJourney] = useState<Journey | null>(null)
  const [selectedRoute, setSelectedRoute] = useState(0)
  const [comparing, setComparing] = useState(false)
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

  // Creates the journey and moves to route selection.
  //
  // The journey genuinely starts here, because POST /api/journey/start is the
  // only endpoint that returns route geometry — there is no "preview routes"
  // call to make first. The button and the banner on the next step both say so
  // rather than implying the user is still just browsing.
  async function findRoutes() {
    if (!user || !resolved) return

    setStage("finding")
    setError("")

    try {
      const { journey: created } = await api.startJourney({
        sheildId: user.sheildId,
        startLocation: resolved.start,
        destination: resolved.end,
        travelMode,
      })

      setJourney(created)
      setSelectedRoute(created.recommendedRoute ?? 0)
      setStage("routes")
      toast.success("Journey started — your guardians are watching over you")
    } catch (err) {
      // Someone already has a journey running (another tab, or a previous
      // session). Recover into route selection for THAT journey rather than
      // dead-ending on an error.
      if (err instanceof ApiError && /already has an active/i.test(err.message)) {
        try {
          const { journey: active } = await api.getCurrentJourney(user.sheildId)
          if (active) {
            setJourney(active)
            setSelectedRoute(active.recommendedRoute ?? 0)
            setStage("routes")
            return
          }
        } catch {
          /* fall through to live tracking */
        }
        navigate("/live-tracking")
        return
      }

      setError(toErrorMessage(err))
      setStage("analyzed")
    }
  }

  // Commits the chosen route and hands over to live tracking.
  function startWithSelectedRoute() {
    if (!journey) return
    setStarting(true)
    // The schema has no "route the user picked" field, so the choice travels
    // to the tracking screen through the browser rather than through a
    // backend change.
    rememberRouteChoice(journey._id, selectedRoute)
    navigate("/live-tracking")
  }

  // Hoisted above the early return so hook order stays stable.
  const markers = useMemo(
    () =>
      [
        pointMarker(journey?.startLocation ?? resolved?.start, "start", "Start"),
        pointMarker(
          journey?.destination ?? resolved?.end,
          "destination",
          "Destination",
        ),
      ].filter(Boolean) as NonNullable<ReturnType<typeof pointMarker>>[],
    [resolved, journey],
  )

  // Scored once per journey, not per render: decoding four polylines and
  // testing every nearby place against each is the expensive part of this
  // screen, and selecting a card must not redo it.
  const scoredRoutes = useMemo(() => scoreRoutes(journey), [journey])

  // Only the `selected` flag changes when a card is tapped, so the map's
  // shallow compare sees a new array but the same geometry — the redraw is a
  // restyle, not a re-decode.
  const routeLayers: RouteLayer[] = useMemo(
    () =>
      scoredRoutes
        .filter((r) => r.route.polyline)
        .map((r) => ({
          id: String(r.index),
          polyline: r.route.polyline,
          color: r.color,
          selected: r.index === selectedRoute,
          label: `via ${r.name} · ${r.etaText}`,
        })),
    [scoredRoutes, selectedRoute],
  )

  const activeRoute =
    scoredRoutes.find((r) => r.index === selectedRoute) ?? scoredRoutes[0] ?? null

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
            <div className="order-1 isolate min-w-0 overflow-hidden rounded-2xl glass">
              <div className="h-[38vh] min-h-[280px] w-full sm:h-[45vh] lg:h-[calc(100vh-13rem)]">
                <MapView
                  markers={markers}
                  routeLayers={routeLayers.length ? routeLayers : undefined}
                  onSelectRoute={(id) => setSelectedRoute(Number(id))}
                  className="h-full w-full"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5">
                <MapLegend kinds={["start", "destination"]} />

                {stage === "routes" && scoredRoutes.length > 0 ? (
                  /* Colour key, so a line on the map and a card below it are
                     unmistakably the same route. */
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {scoredRoutes.map((route) => (
                      <button
                        key={route.index}
                        type="button"
                        onClick={() => setSelectedRoute(route.index)}
                        aria-pressed={route.index === selectedRoute}
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.68rem] transition-colors ${
                          route.index === selectedRoute
                            ? "bg-white/[0.08] text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-full"
                          style={{ background: route.color }}
                        />
                        {ROUTE_KIND_LABEL[route.kind]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-[0.7rem] text-muted-foreground">
                    {markers.length === 2
                      ? "Straight-line preview · full routes appear at the next step"
                      : "Enter a destination to preview the route"}
                  </span>
                )}
              </div>
            </div>

            {/* Panel */}
            <div className="order-2 min-w-0 space-y-4">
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
                    {/* Held at 4 columns across every breakpoint: the 7-column
                        middle state this used to switch to gave Metro's badge
                        too little width to sit on one line, growing that row
                        tall enough to run into the fixed AI-assistant button
                        at some viewport heights. */}
                    <div className="grid grid-cols-4 gap-2">
                      {TRAVEL_MODE_OPTIONS.map(({ mode, icon, badge }) => (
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
                          <span className="flex flex-wrap items-center justify-center gap-1">
                            {mode}
                            {badge && (
                              <span className="rounded-full bg-foreground/10 px-1.5 py-0.5 text-[0.55rem] font-medium leading-none text-muted-foreground">
                                {badge}
                              </span>
                            )}
                          </span>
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

              {(stage === "analyzed" || stage === "finding") && analysis && resolved && (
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
                    onClick={findRoutes}
                    disabled={stage === "finding"}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3.5 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {stage === "finding" ? (
                      <>
                        <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                        Finding safe routes…
                      </>
                    ) : (
                      <>
                        <RouteIcon className="size-4" />
                        Start journey &amp; choose route
                        <ArrowRight className="size-4" />
                      </>
                    )}
                  </button>

                  {/* Said plainly, because pressing the button above really
                      does start the journey — route geometry is only returned
                      by the endpoint that creates one. */}
                  <p className="flex items-start gap-1.5 text-[0.68rem] leading-relaxed text-muted-foreground">
                    <Info className="mt-0.5 size-3 shrink-0 text-secondary" />
                    This starts your journey and alerts your guardians. You&apos;ll
                    pick your route on the next step — SHEild can only fetch real
                    routes once the journey exists.
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      setStage("form")
                      setAnalysis(null)
                      setError("")
                    }}
                    disabled={stage === "finding"}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:opacity-60"
                  >
                    <ArrowLeft className="size-4" />
                    Change details
                  </button>
                </div>
              )}

              {/* Route selection */}
              {stage === "routes" && journey && (
                <div className="animate-pop-in space-y-4">
                  <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.08] p-3.5">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                    <p className="text-xs leading-relaxed text-emerald-100/90">
                      <span className="font-semibold">Journey started.</span> Your
                      guardians are watching. Pick the route you&apos;ll actually
                      take — it changes what they see on their map.
                    </p>
                  </div>

                  {scoredRoutes.length === 0 ? (
                    <div className="rounded-2xl glass p-5 text-sm text-muted-foreground">
                      No route geometry came back for this journey — Maps may be
                      unavailable. Live tracking still works with a straight-line
                      preview.
                    </div>
                  ) : (
                    <>
                      <div>
                        <h2 className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                          <span>
                            {scoredRoutes.length} route
                            {scoredRoutes.length === 1 ? "" : "s"}
                          </span>
                          <span className="text-[0.65rem] normal-case tracking-normal">
                            Swipe to compare
                          </span>
                        </h2>
                        <RouteCardRail
                          routes={scoredRoutes}
                          selectedIndex={selectedRoute}
                          analysis={analysis}
                          onSelect={setSelectedRoute}
                        />
                      </div>

                      <RoutePreview
                        route={activeRoute}
                        origin={journey.startLocation?.address ?? ""}
                        destination={journey.destination?.address ?? ""}
                        analysis={analysis}
                        routeCount={scoredRoutes.length}
                        onCompare={() => setComparing(true)}
                        onStart={startWithSelectedRoute}
                        onBack={() => setSelectedRoute(journey.recommendedRoute ?? 0)}
                        starting={starting}
                      />
                    </>
                  )}

                  {error && <ErrorState message={error} />}

                  {scoredRoutes.length === 0 && (
                    <button
                      type="button"
                      onClick={() => navigate("/live-tracking")}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3.5 text-sm font-semibold text-primary-foreground transition-transform hover:scale-[1.02]"
                    >
                      Continue to live tracking
                      <ArrowRight className="size-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {comparing && scoredRoutes.length > 1 && (
        <RouteComparisonSheet
          routes={scoredRoutes}
          selectedIndex={selectedRoute}
          analysis={analysis}
          onSelect={setSelectedRoute}
          onClose={() => setComparing(false)}
        />
      )}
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
