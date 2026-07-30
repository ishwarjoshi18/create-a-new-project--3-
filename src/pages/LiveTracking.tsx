import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Radar,
  MapPin,
  Flag,
  Route as RouteIcon,
  Phone,
  ShieldCheck,
  CheckCircle2,
  Siren,
  CloudSun,
  Sparkles,
  AlertTriangle,
} from "lucide-react"
import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import {
  EmptyState,
  ErrorState,
  PageLoader,
  CardSkeleton,
} from "@/components/sheild/states"
import {
  MapView,
  MapLegend,
  pointMarker,
  nearbyMarkers,
  type MapControls,
  type MapMarker,
  type NearbyKind,
} from "@/components/sheild/map-view"
import {
  BottomSheet,
  RouteCards,
  NearbyServices,
  riskTone,
  type NearbyGroup,
} from "@/components/sheild/journey-panels"
import {
  MapControlCluster,
  NavStats,
  TurnBanner,
} from "@/components/sheild/navigation-ui"
import {
  ArrivalOverlay,
  EtaStrip,
  RerouteBanner,
  RouteOverview,
  SpeedGauge,
  StepBanner,
} from "@/components/sheild/navigation-hud"
import { JourneySafetyCard } from "@/components/sheild/journey-safety-card"
import {
  ANNOUNCE_GATES,
  arrivalClock,
  buildStepInstruction,
  dueGate,
  indexSteps,
  locateInSteps,
  readTraffic,
} from "@/lib/steps"
import { NotificationCenter } from "@/components/sheild/notification-center"
import { PredictiveRiskCard } from "@/components/sheild/predictive-risk-card"
import { JourneyTimeline } from "@/components/sheild/journey-timeline"

// Module 8: the report form is only fetched when someone chooses to file a
// report, so it never weighs on the live tracking screen's first paint —
// which is the most latency-sensitive screen in the app.
const IncidentReportForm = lazy(() =>
  import("@/components/sheild/incident-report-form").then((m) => ({
    default: m.IncidentReportForm,
  })),
)
import { VoiceCommandBar } from "@/components/sheild/voice-command-bar"
import { ConnectionPill } from "@/components/sheild/live-alert-feed"
import {
  AcknowledgementStatus,
  EmergencyTimer,
  EvidenceTimeline,
  HelpCard as EmergencyHelpCard,
  RecordingPlaceholder,
  type EvidenceEntry,
} from "@/components/sheild/emergency-panel"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import {
  buildInstruction,
  computeNavState,
  estimateEta,
  readSpeed,
  toKmh,
} from "@/lib/navigation"
import { useReroute } from "@/lib/reroute"
import {
  useJourneySafety,
  type JourneySafetyInput,
} from "@/lib/journey-safety"
import { useBattery, useGeoTelemetry, useNetwork } from "@/lib/telemetry"
import {
  cancelSpeech,
  isMuted,
  isSpeechSupported,
  resetSpeechMemory,
  setMuted,
  speak,
} from "@/lib/speech"
import { notify, resetOnce, type NotificationKind } from "@/lib/notifications"
import {
  RT,
  RT_SEND,
  useRealtime,
  useRealtimeEvent,
  type RealtimeAcknowledgement,
  type RealtimeAlert,
  type RealtimePresence,
} from "@/lib/realtime"
import {
  GPS_STALE_MS,
  LONG_STOP_MS,
  activeSignals,
  isEscalation,
  newAlerts,
  usePredictiveRisk,
  type PredictiveInput,
  type RiskLevel,
  type RiskSignalId,
} from "@/lib/predictive"
import { useVoiceCommand } from "@/lib/voice-commands"
import { recallRouteChoice } from "@/lib/route-intel"
import { reverseGeocode } from "@/lib/geo"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { TravelModeBadge } from "@/components/sheild/travel-mode"
import { distanceBetween, formatDistance, getCurrentLocation } from "@/lib/geo"
import type { Journey } from "@/lib/types"

// How often the device persists its position to the backend. Unchanged: this
// is the durable record a guardian who joins late reads back. The socket
// carries the position between these writes, so guardians see movement
// continuously rather than in 30-second steps.
const LOCATION_INTERVAL_MS = 30000
// How often the journey is re-read. With the socket up, status changes arrive
// as events, so the poll drops to a slow safety net instead of the primary
// mechanism.
const JOURNEY_REFRESH_MS = 30000
const JOURNEY_REFRESH_REALTIME_MS = 150000
// A sync older than this means guardians are no longer seeing live movement.
const STALE_SYNC_MS = 90000
// How often live position is pushed over the socket.
const RT_LOCATION_MS = 5000
// Device telemetry (battery, connectivity, risk) changes slowly.
const RT_TELEMETRY_MS = 20000
// Movement under this between fixes reads as "stationary" rather than travel.
const MOVEMENT_METERS = 40
// Close enough to the destination to call it an arrival. Generous enough that
// urban GPS error does not withhold it, tight enough not to fire a block early.
const ARRIVAL_METERS = 45

export default function LiveTrackingPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()

  const [completing, setCompleting] = useState(false)
  const [actionError, setActionError] = useState("")
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const [syncError, setSyncError] = useState("")
  const [now, setNow] = useState(() => Date.now())
  const [selectedRoute, setSelectedRoute] = useState<number | null>(null)
  const [reportingIncident, setReportingIncident] = useState(false)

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

  // Live conditions. journey-risk creates nothing, so it is safe to call for
  // the current leg of an in-progress journey.
  const journeyId = journey?._id
  const { data: live } = useAsync(
    () => {
      if (!journey) return Promise.resolve(null)
      const from = journey.currentLocation?.latitude
        ? journey.currentLocation
        : journey.startLocation
      return api
        .analyzeJourneyRisk({
          startLocation: from,
          destination: journey.destination,
          travelMode: journey.travelMode,
        })
        .then((r) => r.analysis)
        .catch(() => null)
    },
    { enabled: !!journeyId },
  )

  // ==========================================
  // Real-time channel
  // ==========================================
  //
  // Additive to the existing REST flow: every write still goes through the
  // API, and every poll below still runs. The socket only removes the wait
  // between something happening here and a guardian seeing it — and carries
  // the two things the REST contract has no field for: device telemetry and
  // whether a guardian is actually watching.

  const { connected: realtime, emit: rtEmit } = useRealtime("user", {
    enabled: ready && !!user,
  })

  const [guardiansOnline, setGuardiansOnline] = useState(0)
  const [acknowledged, setAcknowledged] = useState<{
    name: string
    at: number
  } | null>(null)

  // Raises an alert locally *and* pushes it to the guardian circle, so the two
  // sides of a journey never hold different versions of what happened.
  const broadcast = useCallback(
    (
      kind: NotificationKind,
      options: {
        title?: string
        body?: string
        once?: boolean
        category?: RealtimeAlert["category"]
        severity?: RealtimeAlert["severity"]
      } = {},
    ) => {
      const created = notify(kind, {
        title: options.title,
        body: options.body,
        once: options.once,
      })

      // `once` returns null while the condition is still active; re-sending
      // would spam the guardian with the same alert every tick.
      if (!created) return

      rtEmit(RT_SEND.ALERT, {
        kind,
        title: created.title,
        body: created.body,
        category: options.category ?? created.category,
        severity: options.severity ?? created.tone,
        journeyId,
      })
    },
    [rtEmit, journeyId],
  )

  useRealtimeEvent<RealtimePresence>("user", RT.PRESENCE, (payload) => {
    setGuardiansOnline(payload.guardiansOnline)
  })

  // The handshake carries the current snapshot, so opening this screen
  // mid-journey shows who is already watching instead of waiting for the next
  // guardian to join or leave.
  useRealtimeEvent<{ presence: RealtimePresence }>(
    "user",
    RT.READY,
    (payload) => {
      if (payload.presence) setGuardiansOnline(payload.presence.guardiansOnline)
    },
  )

  useRealtimeEvent<{ name: string; relation: string }>(
    "user",
    RT.GUARDIAN_CONNECTED,
    (payload) => {
      setGuardiansOnline((count) => Math.max(1, count))
      notify("guardian-connected", {
        title: `${payload.name} is watching your journey`,
        body: `${payload.relation} · live location shared`,
      })
    },
  )

  useRealtimeEvent<{ name: string }>(
    "user",
    RT.GUARDIAN_DISCONNECTED,
    (payload) => {
      setGuardiansOnline((count) => Math.max(0, count - 1))
      notify("guardian-disconnected", {
        title: `${payload.name} went offline`,
        body: "They will still be alerted if you raise an SOS.",
      })
    },
  )

  useRealtimeEvent<RealtimeAcknowledgement>(
    "user",
    RT.GUARDIAN_ACKNOWLEDGED,
    (payload) => {
      setAcknowledged({ name: payload.name, at: payload.at })
      notify("guardian-acknowledged", {
        title: `${payload.name} acknowledged your journey`,
        body: "They have seen your route and are following along.",
      })
    },
  )

  // An alert sent by a guardian ("are you okay?"), surfaced the same way as
  // the app's own.
  useRealtimeEvent<RealtimeAlert>("user", RT.ALERT, (payload) => {
    if (payload.from !== "guardian") return
    notify("guardian-notified", {
      title: payload.title,
      body: payload.body,
      category: payload.category,
      tone: payload.severity,
    })
  })

  // A status change raised from another device (or by the SOS screen in
  // another tab) now lands here immediately instead of on the next poll.
  useRealtimeEvent<{ journeyId: string; status: Journey["status"] }>(
    "user",
    RT.JOURNEY_STATUS,
    (payload) => {
      if (!payload.journeyId || payload.journeyId !== journeyId) return
      setJourney((prev) =>
        prev && prev.status !== payload.status
          ? { ...prev, status: payload.status }
          : prev,
      )
    },
  )

  // ==========================================
  // Live location push
  // ==========================================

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
      setSyncError("")
    } catch (err) {
      // Guardians rely on this: a silent failure would leave the user
      // believing they are being tracked when they are not.
      setSyncError(toErrorMessage(err))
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

  // Quietly re-read the journey so a status change (e.g. Emergency) appears
  // without a manual refresh. Deliberately not reload(), which would flash the
  // skeleton on every poll.
  //
  // With the socket connected, status arrives as an event, so this backs off
  // to a slow reconciliation pass rather than being the mechanism.
  useEffect(() => {
    if (!journeyId || !user) return
    const id = setInterval(
      () => {
        api
          .getCurrentJourney(user.sheildId)
          .then(({ journey: fresh }) => {
            if (fresh) setJourney(fresh)
          })
          .catch(() => {
            /* transient: the next tick retries */
          })
      },
      realtime ? JOURNEY_REFRESH_REALTIME_MS : JOURNEY_REFRESH_MS,
    )
    return () => clearInterval(id)
  }, [journeyId, user, setJourney, realtime])

  // Drives the "synced N ago" freshness label.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(id)
  }, [])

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

  // ==========================================
  // Derived map state
  // ==========================================
  //
  // Computed before the early returns below so the hook order never changes
  // between renders. Null-safe: `journey` may not have arrived yet.

  const emergency = journey?.status === "Emergency"
  const hasPosition = journey?.currentLocation?.latitude != null

  const routes = useMemo(() => journey?.alternativeRoutes ?? [], [journey])
  const recommendedIndex = journey?.recommendedRoute ?? 0

  // A route chosen on the planning screen wins over the recommendation until
  // the user picks a different one here. The Journey schema has no field for
  // "the route the traveller chose", so the choice arrives through the
  // browser rather than through a backend change.
  const plannedIndex = recallRouteChoice(journey?._id)
  const activeIndex = selectedRoute ?? plannedIndex ?? recommendedIndex
  const activeRoute = routes[activeIndex]

  const nearbyGroups: NearbyGroup[] = useMemo(
    () => [
      { kind: "police", places: journey?.nearbyPolice ?? [] },
      { kind: "hospital", places: journey?.nearbyHospitals ?? [] },
      { kind: "petrol", places: journey?.nearbyPetrolPumps ?? [] },
      { kind: "metro", places: journey?.nearbyMetroStations ?? [] },
    ],
    [journey],
  )

  // In an emergency only the two that matter are drawn, so the map does not
  // compete for attention.
  const visibleNearby: NearbyGroup[] = useMemo(
    () =>
      emergency
        ? [
            { kind: "police", places: (journey?.nearbyPolice ?? []).slice(0, 1) },
            {
              kind: "hospital",
              places: (journey?.nearbyHospitals ?? []).slice(0, 1),
            },
          ]
        : nearbyGroups,
    [emergency, journey, nearbyGroups],
  )

  // Memoised so MapView's shallow compare holds and Leaflet layers are not
  // torn down and rebuilt on every poll tick.
  const markers: MapMarker[] = useMemo(
    () =>
      [
        pointMarker(journey?.startLocation, "start", "Start"),
        pointMarker(journey?.destination, "destination", "Destination"),
        hasPosition
          ? pointMarker(journey?.currentLocation, "current", "You are here")
          : null,
        ...nearbyMarkers(visibleNearby),
      ].filter(Boolean) as MapMarker[],
    [journey, hasPosition, visibleNearby],
  )

  const alternates = useMemo(
    () =>
      routes
        .filter((_, i) => i !== activeIndex)
        .map((r) => r.polyline)
        .filter(Boolean),
    [routes, activeIndex],
  )

  // ==========================================
  // Navigation
  // ==========================================

  const [following, setFollowing] = useState(true)
  const [voiceOn, setVoiceOn] = useState(false)
  const [currentRoad, setCurrentRoad] = useState<string | null>(null)
  const [overviewOpen, setOverviewOpen] = useState(false)
  // Shown once on arrival. Dismissing it must not re-arm the overlay, or it
  // would reappear on the next GPS tick while someone is trying to act.
  const [arrivalShown, setArrivalShown] = useState(false)
  const [arrivalOpen, setArrivalOpen] = useState(false)
  const mapControls = useRef<MapControls | null>(null)
  // True while the reroute banner is actually on screen (a few seconds after
  // each status change) — used to hold the notification queue back so the two
  // never occupy the same spot at once.
  const [rerouteBannerActive, setRerouteBannerActive] = useState(false)

  // Live sensors. The geolocation watch reuses the permission tracking already
  // holds, so this adds no second prompt.
  const telemetry = useGeoTelemetry(!!journeyId)
  const battery = useBattery()
  const network = useNetwork()

  useEffect(() => setVoiceOn(!isMuted()), [])

  // ==========================================
  // Rerouting
  // ==========================================
  //
  // Every route stored on the Journey starts from the ORIGINAL origin, so once
  // the traveller leaves the planned line none of them describes how to get
  // from where she is to where she is going. This asks the backend for fresh
  // directions from the live position.
  //
  // `offRoute` is read from a ref inside the hook, so the circular dependency
  // here is safe: deviation is measured against whichever route is currently
  // being navigated, including one this hook produced.

  const offRouteRef = useRef(false)

  const reroute = useReroute({
    journeyId,
    position: telemetry.position,
    destination: journey?.destination,
    offRoute: offRouteRef.current,
    // Suspended during an emergency. An SOS is not the moment to redraw the
    // line under someone, and a guardian watching should keep seeing the route
    // the alert was raised against.
    enabled: !!journeyId && journey?.status !== "Emergency",
  })

  // The rerouted line takes over navigation when there is one. The Journey
  // document is untouched, so the record a guardian is watching still shows
  // the route this journey was planned and scored against.
  const activePolyline =
    reroute.route?.polyline || activeRoute?.polyline || journey?.polyline || ""

  // The live fix is fresher than the last position persisted server-side.
  const livePosition = useMemo(() => {
    if (telemetry.position) return telemetry.position
    if (journey?.currentLocation?.latitude != null) {
      return {
        lat: journey.currentLocation.latitude,
        lng: journey.currentLocation.longitude,
      }
    }
    return null
  }, [telemetry.position, journey])

  const straightLineRemaining = useMemo(
    () =>
      journey
        ? distanceBetween(
            journey.currentLocation?.latitude
              ? journey.currentLocation
              : journey.startLocation,
            journey.destination,
          )
        : null,
    [journey],
  )

  const nav = useMemo(
    () => computeNavState(activePolyline, livePosition, straightLineRemaining),
    [activePolyline, livePosition, straightLineRemaining],
  )

  // Published for the reroute watch, which reads it on its own clock.
  offRouteRef.current = nav.offRoute

  // ==========================================
  // Step-based turn-by-turn
  // ==========================================
  //
  // Directions steps carry real maneuvers and real road names. When the active
  // route has them they drive navigation; the geometry-derived `nav` above
  // stays as the fallback for journeys recorded before this build and for
  // routes created while Maps billing was off.

  // The route actually being navigated: a recalculated one when a deviation
  // produced it, otherwise the one selected from the journey's own set. Steps,
  // traffic and ETA all read from this so they describe the line on screen
  // rather than the line the journey started on.
  const navigatedRoute = reroute.route ?? activeRoute

  const routeSteps = useMemo(() => navigatedRoute?.steps ?? [], [navigatedRoute])
  const hasSteps = routeSteps.length > 0

  // Decoding every step polyline on each GPS tick would be wasteful, so the
  // index is built once per route.
  const indexedSteps = useMemo(() => indexSteps(routeSteps), [routeSteps])

  const stepPosition = useMemo(
    () => (hasSteps ? locateInSteps(indexedSteps, livePosition) : null),
    [hasSteps, indexedSteps, livePosition],
  )

  const stepInstruction = useMemo(
    () => buildStepInstruction(stepPosition, indexedSteps),
    [stepPosition, indexedSteps],
  )

  const instruction = useMemo(
    () =>
      buildInstruction({
        turn: nav.upcoming,
        distanceToTurn: nav.distanceToTurn,
        remainingMeters: nav.remainingMeters,
        road: currentRoad ?? undefined,
      }),
    [nav, currentRoad],
  )

  // Distance still to travel ALONG THE ROUTE. Distinct from the straight-line
  // `remainingMeters` further down, which pairs with a straight-line total to
  // drive the progress bar — mixing the two would make progress jump.
  const routeRemainingMeters = stepPosition?.remainingMeters ?? nav.remainingMeters

  const speedKmh = toKmh(telemetry.speedMps)

  // Live traffic, straight from Directions' duration_in_traffic. Reports
  // "unavailable" rather than "clear" when Google returned no traffic model.
  const traffic = useMemo(
    () =>
      readTraffic(
        navigatedRoute?.durationValue ?? journey?.durationSeconds,
        navigatedRoute?.trafficDurationValue ?? journey?.trafficDurationSeconds,
      ),
    [navigatedRoute, journey?.durationSeconds, journey?.trafficDurationSeconds],
  )

  const navEta = useMemo(
    () =>
      estimateEta({
        remainingMeters: routeRemainingMeters,
        speedMps: telemetry.speedMps,
        // Prefer the traffic-aware duration: pacing the ETA off free-flow time
        // is what makes a navigation app promise an arrival it cannot meet.
        routeDurationSeconds:
          navigatedRoute?.trafficDurationValue ||
          journey?.trafficDurationSeconds ||
          navigatedRoute?.durationValue ||
          journey?.durationSeconds,
        routeDistanceMeters: navigatedRoute?.distanceValue ?? journey?.distanceMeters,
      }),
    [routeRemainingMeters, telemetry.speedMps, navigatedRoute, journey],
  )

  // Live speed, read against what this travel mode normally sustains. SHEild
  // has no posted speed limits, so the warning is phrased as a mismatch with
  // the mode rather than as a limit breach — see readSpeed.
  const speedAdvisory = useMemo(
    () => readSpeed(speedKmh, journey?.travelMode),
    [speedKmh, journey?.travelMode],
  )

  // Steps carry their own per-step durations, which beat a distance-scaled
  // estimate once the traveller is partway through the route.
  const etaSeconds =
    stepPosition && stepPosition.remainingSeconds > 0
      ? stepPosition.remainingSeconds
      : navEta

  const arrivalAt = useMemo(() => arrivalClock(etaSeconds, now), [etaSeconds, now])

  // Nearest safe place, measured from the live position rather than the route
  // start, so the AI companion can state a distance that is actually true now.
  const nearestSafePlace = useMemo(() => {
    if (!livePosition || !journey) return null
    const candidates = [
      ...(journey.nearbyPolice ?? []).map((x) => ({ ...x, type: "Police station" })),
      ...(journey.nearbyHospitals ?? []).map((x) => ({ ...x, type: "Hospital" })),
    ].filter((x) => x.latitude != null && x.longitude != null)

    let best: { name: string; type: string; meters: number } | null = null
    for (const c of candidates) {
      const meters = distanceBetween(
        { latitude: livePosition.lat, longitude: livePosition.lng },
        { latitude: c.latitude, longitude: c.longitude },
      )
      if (meters != null && (!best || meters < best.meters)) {
        best = { name: c.name, type: c.type, meters }
      }
    }
    return best
  }, [livePosition, journey])

  // Current road. Reverse geocoding is billed, so it refreshes only after the
  // device has actually moved.
  const lastRoadFixRef = useRef<{ lat: number; lng: number } | null>(null)
  useEffect(() => {
    if (!livePosition) return
    const previous = lastRoadFixRef.current
    const moved =
      !previous ||
      Math.abs(previous.lat - livePosition.lat) > 0.0009 ||
      Math.abs(previous.lng - livePosition.lng) > 0.0009
    if (!moved) return

    lastRoadFixRef.current = livePosition
    let cancelled = false
    void reverseGeocode(livePosition.lat, livePosition.lng).then((address) => {
      if (cancelled || !address) return
      setCurrentRoad(address.split(",")[0]?.trim() || null)
    })
    return () => {
      cancelled = true
    }
  }, [livePosition])

  // ==========================================
  // Movement
  // ==========================================
  //
  // "Stopped" is a real safety signal — a long unexplained halt mid-journey is
  // one of the things a guardian would want to know about — but it is not
  // recoverable from a single position. It is tracked here from consecutive
  // fixes and fed to the predictive engine.

  const lastMovementRef = useRef<{ lat: number; lng: number; at: number } | null>(
    null,
  )
  const [stationarySince, setStationarySince] = useState<number | null>(null)

  useEffect(() => {
    if (!journeyId || !livePosition) return

    const at = Date.now()
    const previous = lastMovementRef.current

    if (!previous) {
      lastMovementRef.current = { ...livePosition, at }
      setStationarySince(at)
      return
    }

    const moved = distanceBetween(
      { latitude: previous.lat, longitude: previous.lng },
      { latitude: livePosition.lat, longitude: livePosition.lng },
    )

    if (moved != null && moved >= MOVEMENT_METERS) {
      lastMovementRef.current = { ...livePosition, at }
      setStationarySince(at)
    }
  }, [journeyId, livePosition])

  // ==========================================
  // Predictive AI
  // ==========================================

  const gpsAgeMs = telemetry.updatedAt != null ? now - telemetry.updatedAt : null
  const stoppedForMs = stationarySince != null ? now - stationarySince : null

  const riskInput: PredictiveInput = useMemo(
    () => ({
      journeyActive: !!journeyId,
      emergency,
      offRoute: nav.offRoute,
      offRouteMeters: nav.match?.offRouteMeters ?? null,
      remainingMeters: nav.remainingMeters,
      speedKmh,
      stoppedForMs,
      hour: new Date(now).getHours(),
      weatherDescription: live?.weather?.description ?? null,
      baseRiskLevel: live?.riskLevel ?? journey?.riskLevel ?? null,
      safetyScore: journey?.safetyScore ?? null,
      nearestSafePlace,
      gpsAgeMs,
      online: network.online,
      batteryLevel: battery?.level ?? null,
      batteryCharging: battery?.charging ?? false,
      guardianCount: guardians.length,
      guardiansOnline,
      acknowledgedAt: acknowledged?.at ?? null,
      journeyStartedAt: journey?.startedAt
        ? new Date(journey.startedAt).getTime()
        : null,
    }),
    [
      journeyId,
      emergency,
      nav.offRoute,
      nav.match?.offRouteMeters,
      nav.remainingMeters,
      speedKmh,
      stoppedForMs,
      now,
      live?.weather?.description,
      live?.riskLevel,
      journey?.riskLevel,
      journey?.safetyScore,
      journey?.startedAt,
      nearestSafePlace,
      gpsAgeMs,
      network.online,
      battery?.level,
      battery?.charging,
      guardians.length,
      guardiansOnline,
      acknowledged?.at,
    ],
  )

  const assessment = usePredictiveRisk(riskInput)

  // ==========================================
  // Journey Safety Score
  // ==========================================
  //
  // A third rating, and deliberately a different question from the two above.
  // `journey.safetyScore` rates the ROUTE once, from emergency-service
  // coverage. `assessment` rates the MOMENT, from device signals. This rates
  // the JOURNEY: the hour, the community's reports along this route, the
  // weather, the mode of travel, its length, deviations and who is watching.
  //
  // Every input is real. The community reports come from the same endpoint the
  // Community Safety Map reads, matched to this route's own geometry.

  // Reports near the route. Fetched once per journey: a report filed while
  // someone is mid-journey is not worth a poll, and this endpoint is the one
  // the community map already uses.
  const journeyStart = journey?.startLocation
  const { data: nearbyReports } = useAsync(
    () =>
      api
        .getIncidentMap({
          lat: journeyStart?.latitude,
          lng: journeyStart?.longitude,
          // Wide enough to cover a city journey's whole corridor; the engine
          // then narrows to what actually lies along the route.
          radius: 15000,
          days: 30,
          limit: 200,
        })
        .catch(() => null),
    { enabled: !!journeyId && journeyStart?.latitude != null },
  )

  // Deviations are counted here rather than re-read from the timeline: the
  // timeline panel already fetches it, and a second request for a number this
  // screen can observe directly would be a duplicate call for no new fact.
  const [deviationCount, setDeviationCount] = useState(0)
  const wasOffRouteRef = useRef(false)

  useEffect(() => {
    if (nav.offRoute && !wasOffRouteRef.current) {
      setDeviationCount((count) => count + 1)
    }
    wasOffRouteRef.current = nav.offRoute
  }, [nav.offRoute])

  useEffect(() => {
    // A new journey starts from zero.
    setDeviationCount(0)
    wasOffRouteRef.current = false
  }, [journeyId])

  const journeyStartedAtMs = journey?.startedAt
    ? new Date(journey.startedAt).getTime()
    : null

  const safetyInput: JourneySafetyInput = useMemo(
    () => ({
      polyline: activePolyline,
      incidents: nearbyReports ? nearbyReports.incidents : null,
      hour: new Date(now).getHours(),
      weatherDescription: live?.weather?.description ?? null,
      travelMode: journey?.travelMode ?? null,
      plannedDurationSeconds:
        navigatedRoute?.trafficDurationValue ||
        navigatedRoute?.durationValue ||
        journey?.trafficDurationSeconds ||
        journey?.durationSeconds ||
        null,
      elapsedSeconds:
        journeyStartedAtMs != null
          ? Math.max(0, Math.round((now - journeyStartedAtMs) / 1000))
          : null,
      offRoute: nav.offRoute,
      offRouteMeters: nav.match?.offRouteMeters ?? null,
      deviationCount,
      guardianCount: guardians.length,
      guardiansOnline,
      guardianAcknowledged: !!acknowledged,
      police: journey?.nearbyPolice,
      hospitals: journey?.nearbyHospitals,
      emergency,
    }),
    [
      activePolyline,
      nearbyReports,
      now,
      live?.weather?.description,
      journey?.travelMode,
      journey?.trafficDurationSeconds,
      journey?.durationSeconds,
      journey?.nearbyPolice,
      journey?.nearbyHospitals,
      navigatedRoute,
      journeyStartedAtMs,
      nav.offRoute,
      nav.match?.offRouteMeters,
      deviationCount,
      guardians.length,
      guardiansOnline,
      acknowledged,
      emergency,
    ],
  )

  const journeySafety = useJourneySafety(safetyInput)

  // A journey crossing from green into yellow or red is worth telling the
  // guardian circle about — and only the crossing, not every re-rating, or the
  // alert becomes the thing people learn to ignore.
  const previousBandRef = useRef<typeof journeySafety.band | null>(null)
  useEffect(() => {
    const previous = previousBandRef.current
    previousBandRef.current = journeySafety.band

    if (!journeyId || !previous || previous === journeySafety.band) return

    const order = { green: 0, yellow: 1, red: 2 } as const
    if (order[journeySafety.band] <= order[previous]) return

    broadcast("risk-escalated", {
      title:
        journeySafety.band === "red"
          ? `Journey becoming unsafe — safety score ${journeySafety.score}`
          : `Journey safety score dropped to ${journeySafety.score}`,
      body: journeySafety.headline,
      category: "ai",
      severity: journeySafety.band === "red" ? "danger" : "warning",
    })
  }, [
    journeySafety.band,
    journeySafety.score,
    journeySafety.headline,
    journeyId,
    broadcast,
  ])

  // Only an escalation is announced. Telling someone their risk dropped from
  // MEDIUM to LOW every few minutes is noise, and noise is what makes people
  // stop reading safety alerts.
  const previousLevelRef = useRef<RiskLevel | null>(null)
  useEffect(() => {
    const previous = previousLevelRef.current
    previousLevelRef.current = assessment.level

    if (!journeyId || !isEscalation(previous, assessment.level)) return

    broadcast("risk-escalated", {
      title: `Risk raised to ${assessment.level}`,
      body: assessment.action,
      category: "ai",
      severity: assessment.level === "CRITICAL" ? "danger" : "warning",
    })
  }, [assessment.level, assessment.action, journeyId, broadcast])

  // The companion speaks up on its own the moment a condition appears, rather
  // than waiting to be read. It fires on the TRANSITION into a signal, so a
  // risk that stays true does not nag — and each announcement carries the
  // reason it was raised, into the notification centre as well as out loud.
  const activeSignalsRef = useRef<Set<RiskSignalId>>(new Set())
  useEffect(() => {
    if (!journeyId) {
      activeSignalsRef.current = new Set()
      return
    }

    const fresh = newAlerts(assessment, activeSignalsRef.current)
    activeSignalsRef.current = activeSignals(assessment)

    if (!fresh.length) return

    for (const alert of fresh) {
      notify("ai-recommendation", {
        title: alert.signal.label,
        body: `${alert.recommendation.text} — ${alert.recommendation.why}`,
        category: "ai",
        tone: alert.signal.weight >= 20 ? "warning" : "info",
      })
    }

    // Only the most serious is spoken. Reading four alerts aloud back-to-back
    // is how a co-pilot becomes something you mute.
    if (voiceOn) {
      speak(fresh[0].spoken, { force: true, interrupt: true })
    }
  }, [assessment, journeyId, voiceOn])

  // ==========================================
  // Streaming to guardians
  // ==========================================

  const lastLocationSentRef = useRef(0)

  useEffect(() => {
    if (!journeyId || !realtime || !telemetry.position) return

    const at = Date.now()
    if (at - lastLocationSentRef.current < RT_LOCATION_MS) return
    lastLocationSentRef.current = at

    rtEmit(RT_SEND.LOCATION, {
      journeyId,
      currentLocation: {
        latitude: telemetry.position.lat,
        longitude: telemetry.position.lng,
        address: currentRoad ?? "",
      },
      speedKmh,
      heading: telemetry.heading,
      accuracyMeters: telemetry.accuracyMeters,
    })
  }, [
    journeyId,
    realtime,
    telemetry.position,
    telemetry.heading,
    telemetry.accuracyMeters,
    speedKmh,
    currentRoad,
    rtEmit,
  ])

  // Battery, connectivity and GPS health have no column on the Journey schema
  // and no field on update-location, so the guardian portal has never been
  // able to show them. Relayed live rather than persisted — a schema change
  // would be the wrong price for a value that is only meaningful right now.
  const telemetrySnapshotRef = useRef<Record<string, unknown>>({})
  telemetrySnapshotRef.current = {
    batteryLevel: battery?.level ?? null,
    batteryCharging: battery?.charging ?? false,
    online: network.online,
    effectiveType: network.effectiveType,
    gpsHealthy: gpsAgeMs == null || gpsAgeMs <= GPS_STALE_MS,
    speedKmh,
    riskLevel: assessment.level,
    riskScore: assessment.score,
  }

  useEffect(() => {
    if (!journeyId || !realtime) return

    const send = () =>
      rtEmit(RT_SEND.TELEMETRY, {
        journeyId,
        ...telemetrySnapshotRef.current,
      })

    send()
    const id = setInterval(send, RT_TELEMETRY_MS)
    return () => clearInterval(id)
  }, [journeyId, realtime, rtEmit])

  // ==========================================
  // Voice guidance
  // ==========================================

  // Staged announcements, the way real navigation speaks: a maneuver is called
  // out at 2 km, 1 km, 500 m, 200 m and again on approach — once each — rather
  // than re-read on every GPS tick. Without gates the same sentence repeats
  // every few seconds, which is why the old version leaned on speech.ts's
  // 12-second dedupe to stay bearable.
  const firedGatesRef = useRef<{ stepIndex: number; fired: Set<number> }>({
    stepIndex: -1,
    fired: new Set(),
  })

  useEffect(() => {
    if (!voiceOn || !journeyId || !stepInstruction || !stepPosition) return

    // A new maneuver resets the ladder.
    if (firedGatesRef.current.stepIndex !== stepPosition.index) {
      firedGatesRef.current = { stepIndex: stepPosition.index, fired: new Set() }
    }

    if (stepInstruction.kind === "arrive") {
      const { fired } = firedGatesRef.current
      if (!fired.has(0)) {
        fired.add(0)
        speak(stepInstruction.speech, { force: true })
      }
      return
    }

    const gate = dueGate(stepInstruction.distanceMeters, firedGatesRef.current.fired)
    if (gate == null) return

    // Mark every looser gate as spent too: crossing 200 m directly from 900 m
    // (a GPS gap, a tunnel) must not queue up four announcements at once.
    for (const candidate of ANNOUNCE_GATES) {
      if (candidate >= gate) firedGatesRef.current.fired.add(candidate)
    }

    speak(stepInstruction.speech, { force: true })
  }, [voiceOn, journeyId, stepInstruction, stepPosition])

  // Fallback for journeys with no step data: the original behaviour, unchanged.
  useEffect(() => {
    if (!voiceOn || !journeyId || hasSteps) return
    if (instruction.kind === "straight" && instruction.distanceMeters == null) return
    speak(instruction.speech)
  }, [voiceOn, journeyId, instruction, hasSteps])

  useEffect(() => {
    if (!voiceOn || !nav.offRoute) return
    speak("You have left the planned route.", { force: true, interrupt: true })
  }, [voiceOn, nav.offRoute])

  // ==========================================
  // Notifications
  // ==========================================

  useEffect(() => {
    if (!journeyId) return
    broadcast("journey-started", {
      body: journey?.destination?.address
        ? `Heading to ${journey.destination.address}`
        : undefined,
      once: true,
    })
  }, [journeyId, journey?.destination?.address, broadcast])

  // Frees the "journey started" once-guard when this screen is left, so the
  // next journey — started fresh after this one ends, in the same tab — gets
  // its own toast too. Every other once-guarded notification here resets when
  // its condition clears (back on route, battery recovered, etc); this is the
  // equivalent for "a journey is now active" clearing when this one isn't.
  useEffect(() => {
    return () => resetOnce("journey-started")
  }, [])

  useEffect(() => {
    if (nav.offRoute) {
      broadcast("off-route", {
        body: "Head back to the route, or switch to an alternative below.",
        once: true,
      })
    } else {
      resetOnce("off-route")
    }
  }, [nav.offRoute, broadcast])

  useEffect(() => {
    if (nav.remainingMeters > 0 && nav.remainingMeters <= 250) {
      notify("destination-near", {
        body: "Confirm your safe arrival when you get there.",
        once: true,
      })
    }
  }, [nav.remainingMeters])

  useEffect(() => {
    if (battery && battery.level <= 0.2 && !battery.charging) {
      broadcast("low-battery", {
        body: `${Math.round(battery.level * 100)}% left. Your guardians rely on this device staying on.`,
        once: true,
      })
    } else if (battery && (battery.level > 0.25 || battery.charging)) {
      resetOnce("low-battery")
    }
  }, [battery, broadcast])

  useEffect(() => {
    if (!network.online) {
      // The socket is down too when this fires, so the alert cannot reach the
      // guardian from here. It is recorded locally and the guardian portal
      // detects the same loss from its own side as a stalled connection.
      notify("no-internet", {
        body: "Your location cannot reach your guardians right now.",
        once: true,
      })
    } else {
      resetOnce("no-internet")
    }
  }, [network.online])

  // GPS loss is distinct from network loss: the phone is online and the socket
  // is up, but the position everyone is looking at has stopped being true.
  useEffect(() => {
    if (!journeyId || gpsAgeMs == null) return

    if (gpsAgeMs > GPS_STALE_MS) {
      broadcast("gps-lost", {
        body: "Your position hasn't updated. Move into the open if you can.",
        once: true,
      })
    } else {
      resetOnce("gps-lost")
    }
  }, [journeyId, gpsAgeMs, broadcast])

  useEffect(() => {
    if (!journeyId || stoppedForMs == null) return

    if (stoppedForMs >= LONG_STOP_MS) {
      broadcast("long-stop", {
        body: "You have been stationary for a while. Your guardians can see this.",
        once: true,
      })
    } else {
      resetOnce("long-stop")
    }
  }, [journeyId, stoppedForMs, broadcast])

  useEffect(() => {
    if (live?.riskLevel === "High") {
      broadcast("unsafe-area", { body: live.headline || undefined, once: true })
    } else if (live?.riskLevel) {
      resetOnce("unsafe-area")
    }
  }, [live?.riskLevel, live?.headline, broadcast])

  useEffect(() => {
    const description = live?.weather?.description ?? ""
    if (/rain|storm|thunder|hail/i.test(description)) {
      broadcast("heavy-rain", { body: description, once: true })
    }
  }, [live?.weather?.description, broadcast])

  useEffect(() => {
    if (journey?.status === "Emergency") {
      broadcast("sos-triggered", {
        body: "Your guardians have your live location.",
        once: true,
      })
    }
  }, [journey?.status, broadcast])

  // Losing sync is the real-world equivalent of the journey pausing: guardians
  // stop receiving updates until it recovers.
  const wasSyncingRef = useRef(true)
  useEffect(() => {
    const healthy = !syncError
    if (!healthy && wasSyncingRef.current) {
      broadcast("journey-paused", { body: "Location updates have stopped." })
    } else if (healthy && !wasSyncingRef.current) {
      broadcast("journey-resumed", { body: "Location updates have resumed." })
    }
    wasSyncingRef.current = healthy
  }, [syncError, broadcast])

  function toggleVoice() {
    const next = !voiceOn
    setVoiceOn(next)
    setMuted(!next)
    resetSpeechMemory()
    if (next) speak("Voice guidance on.", { force: true })
  }

  // ==========================================
  // Emergency evidence
  // ==========================================
  //
  // A running record of what SHEild actually observed during an emergency.
  // Only real events are written: no inferred detail, and nothing is invented
  // to fill the timeline out.

  const [evidence, setEvidence] = useState<EvidenceEntry[]>([])
  const [captureArmed, setCaptureArmed] = useState(false)
  const evidenceSeqRef = useRef(0)

  const recordEvidence = useCallback(
    (kind: EvidenceEntry["kind"], label: string, detail?: string) => {
      evidenceSeqRef.current += 1
      const at = Date.now()
      setEvidence((previous) =>
        [
          ...previous,
          { id: `${at}-${evidenceSeqRef.current}`, kind, label, detail, at },
        ].slice(-60),
      )
    },
    [],
  )

  const emergencyStartedAt = journey?.emergencyTime
    ? new Date(journey.emergencyTime).getTime()
    : null

  // Opening entry, written once when the emergency begins.
  const emergencyLoggedRef = useRef(false)
  useEffect(() => {
    if (!emergency) {
      emergencyLoggedRef.current = false
      setEvidence([])
      setCaptureArmed(false)
      return
    }
    if (emergencyLoggedRef.current) return
    emergencyLoggedRef.current = true

    recordEvidence(
      "sos",
      "Emergency SOS raised",
      journey?.currentLocation?.address
        ? `Last known position: ${journey.currentLocation.address}`
        : undefined,
    )
  }, [emergency, journey?.currentLocation?.address, recordEvidence])

  // Position fixes while the emergency runs. Throttled to one entry a minute:
  // a timeline with a line every five seconds is unreadable.
  const lastEvidenceFixRef = useRef(0)
  useEffect(() => {
    if (!emergency || !livePosition) return
    const at = Date.now()
    if (at - lastEvidenceFixRef.current < 60000) return
    lastEvidenceFixRef.current = at

    recordEvidence(
      "location",
      "Position recorded",
      `${livePosition.lat.toFixed(5)}, ${livePosition.lng.toFixed(5)}${
        currentRoad ? ` · ${currentRoad}` : ""
      }`,
    )
  }, [emergency, livePosition, currentRoad, recordEvidence])

  useEffect(() => {
    if (!emergency) return
    recordEvidence(
      "network",
      network.online ? "Connection restored" : "Connection lost",
      network.online
        ? "Live location is reaching your guardians again."
        : "Location updates stopped reaching your guardians.",
    )
  }, [emergency, network.online, recordEvidence])

  useEffect(() => {
    if (!emergency || !acknowledged) return
    recordEvidence(
      "guardian",
      `${acknowledged.name} acknowledged the emergency`,
      "They have your live location open.",
    )
  }, [emergency, acknowledged, recordEvidence])

  function toggleCapture(next: boolean) {
    setCaptureArmed(next)
    recordEvidence(
      "recording",
      next ? "Capture marked as started" : "Capture marked as stopped",
      next
        ? "SHEild is not recording audio or video — this is a timestamp."
        : undefined,
    )
  }

  // ==========================================
  // Arrival
  // ==========================================
  //
  // Fires from the live position rather than from the "I've arrived" button,
  // so reaching the destination is acknowledged even when the phone is in a
  // pocket. Suppressed during an emergency: a celebration is the wrong thing
  // to put on screen while an SOS is live.

  useEffect(() => {
    if (!journeyId || arrivalShown || emergency) return
    if (routeRemainingMeters > 0 && routeRemainingMeters <= ARRIVAL_METERS) {
      setArrivalShown(true)
      setArrivalOpen(true)
      if (voiceOn) {
        speak("You have arrived at your destination.", {
          force: true,
          interrupt: true,
        })
      }
    }
  }, [journeyId, routeRemainingMeters, arrivalShown, emergency, voiceOn])

  // ==========================================
  // Voice commands
  // ==========================================
  //
  // "Start journey", "Send SOS" and "Call guardian" are route changes handled
  // by the command bar itself. These three need the live journey, so they are
  // answered here.

  useVoiceCommand((id) => {
    if (id === "end-journey") {
      speak("Confirming your safe arrival.", { force: true, interrupt: true })
      void completeJourney()
      return
    }

    if (id === "repeat-navigation") {
      // Asking out loud for the instruction is an explicit request to hear it,
      // so a muted session is un-muted rather than silently ignoring them.
      if (isMuted()) {
        setMuted(false)
        setVoiceOn(true)
      }
      speak(instruction.speech, { force: true, interrupt: true })
      return
    }

    if (id === "mute-navigation") {
      setVoiceOn(false)
      setMuted(true)
      cancelSpeech()
    }
  })

  if (!ready) return <PageLoader />

  if (loading && !journey) {
    return (
      <Shell>
        <div className="space-y-4">
          <CardSkeleton className="h-72" />
          <CardSkeleton className="h-40" />
        </div>
      </Shell>
    )
  }

  if (error) {
    return (
      <Shell>
        <ErrorState message={error} onRetry={reload} />
      </Shell>
    )
  }

  if (!journey) {
    return (
      <Shell>
        <div className="mx-auto max-w-lg space-y-4">
          <EmptyState
            icon={<Radar className="size-5 text-secondary" />}
            title="No active journey"
            desc="Start a journey to share your live location with your guardian circle."
          />
          <button
            type="button"
            onClick={() => navigate("/start-journey")}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
          >
            Start a journey
          </button>
        </div>
      </Shell>
    )
  }

  // ==========================================
  // Derived journey state
  // ==========================================

  const polyline = activeRoute?.polyline || journey.polyline || ""

  const totalMeters = distanceBetween(journey.startLocation, journey.destination)
  const remainingMeters = hasPosition
    ? distanceBetween(journey.currentLocation, journey.destination)
    : totalMeters

  const progress =
    totalMeters && remainingMeters != null && totalMeters > 0
      ? Math.max(0, Math.min(100, Math.round((1 - remainingMeters / totalMeters) * 100)))
      : 0

  const legendKinds: MapMarker["kind"][] = [
    "start",
    "destination",
    ...(hasPosition ? (["current"] as const) : []),
    ...visibleNearby.filter((g) => g.places.length).map((g) => g.kind),
  ]

  const safetyScore = journey.safetyScore ?? 0
  const liveRisk = live?.riskLevel ?? journey.riskLevel
  const tone = riskTone(liveRisk)

  const syncAgeMs = lastSync ? now - lastSync.getTime() : null
  const stale = syncAgeMs != null && syncAgeMs > STALE_SYNC_MS

  const nearestPolice = journey.nearbyPolice?.[0]
  const nearestHospital = journey.nearbyHospitals?.[0]

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-4 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-7xl">
          {/* Emergency banner */}
          {emergency && (
            <div className="mb-4 flex items-start gap-3 rounded-2xl border border-rose-500/50 bg-rose-500/10 p-4">
              <span className="relative mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-rose-500/20">
                <span className="absolute inset-0 animate-pulse-ring rounded-xl bg-rose-500/30" />
                <Siren className="relative size-4 text-rose-300" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-rose-100">
                  Emergency mode active
                </p>
                <p className="text-xs text-rose-200/80">
                  Your guardians have been alerted and are tracking your live
                  location. The nearest police station and hospital are
                  highlighted below.
                </p>
              </div>
              {/* How long this has been running is the first thing anyone
                  responding asks. */}
              <EmergencyTimer startedAt={emergencyStartedAt} className="shrink-0" />
            </div>
          )}

          <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className={`flex size-11 items-center justify-center rounded-2xl ring-1 ${
                  emergency
                    ? "bg-rose-500/15 ring-rose-500/40"
                    : "bg-primary/15 ring-primary/40"
                }`}
              >
                <Radar
                  className={`size-5 ${emergency ? "text-rose-300" : "text-secondary"}`}
                />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {emergency ? "Emergency tracking" : "Live journey"}
                </h1>
                <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <StatusPill emergency={emergency} />
                  <TravelModeBadge mode={journey.travelMode} />
                  <ConnectionPill connected={realtime} />
                </p>
              </div>
            </div>
          </header>

          {/* Sync warning */}
          {(syncError || stale) && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-300" />
              <div className="min-w-0 text-xs">
                <p className="font-medium text-amber-100">
                  {syncError
                    ? "Location isn't reaching your guardians"
                    : "Location hasn't updated recently"}
                </p>
                <p className="text-amber-200/80">
                  {syncError ||
                    "Your guardians may be seeing an old position. Check your connection and location permission."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void pushLocation()}
                className="ml-auto shrink-0 rounded-lg border border-amber-400/40 px-2.5 py-1 text-[0.7rem] font-medium text-amber-100 transition-colors hover:bg-amber-400/15"
              >
                Retry
              </button>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_26rem]">
            {/* Map + navigation chrome */}
            <div className="overflow-hidden rounded-2xl glass">
              <div className="relative h-[52vh] min-h-[340px] w-full lg:h-[calc(100vh-14rem)]">
                <MapView
                  markers={markers}
                  polyline={polyline}
                  alternatePolylines={alternates}
                  emergency={emergency}
                  follow={following}
                  controlsRef={mapControls}
                  onUserInteract={() => setFollowing(false)}
                  hideDefaultZoom
                  // Turns the "you are here" dot into a heading cone and lets
                  // the map ease it between fixes instead of teleporting.
                  heading={telemetry.heading}
                  className="h-full w-full"
                />

                {/* Maneuver banner. Real Directions steps when the route has
                    them; the geometry-derived banner otherwise. Below it, one
                    slot at a time: the reroute banner when there's something
                    to say about the route, the notification queue otherwise —
                    they never compete for the same space. Right margin is
                    widened past inset-x-3 so nothing here runs under the map
                    control cluster anchored at the same top-right corner. */}
                <div className="pointer-events-none absolute left-3 right-16 top-3 z-[500] space-y-2">
                  {stepInstruction && !nav.offRoute ? (
                    <StepBanner
                      instruction={stepInstruction}
                      currentRoad={currentRoad}
                      emergency={emergency}
                    />
                  ) : (
                    <TurnBanner
                      instruction={instruction}
                      currentRoad={currentRoad}
                      offRoute={nav.offRoute}
                      emergency={emergency}
                    />
                  )}

                  <div className="pointer-events-auto">
                    <RerouteBanner
                      status={reroute.status}
                      error={reroute.error}
                      count={reroute.count}
                      autoAvailable={reroute.autoAvailable}
                      onReroute={reroute.reroute}
                      onDismiss={reroute.dismiss}
                      onActiveChange={setRerouteBannerActive}
                    />
                  </div>

                  <NotificationCenter embedded paused={rerouteBannerActive} />
                </div>

                <MapControlCluster
                  onZoomIn={() => mapControls.current?.zoomIn()}
                  onZoomOut={() => mapControls.current?.zoomOut()}
                  onRecenter={() => {
                    setFollowing(true)
                    mapControls.current?.recenter()
                  }}
                  onFitRoute={() => {
                    setFollowing(false)
                    mapControls.current?.fitRoute()
                  }}
                  following={following}
                  heading={telemetry.heading}
                  voiceOn={voiceOn}
                  onToggleVoice={toggleVoice}
                  voiceSupported={isSpeechSupported()}
                />

                {/* Route overview, over the map so the step list can be read
                    against the route it describes. */}
                {overviewOpen && hasSteps && (
                  <div className="absolute inset-x-3 bottom-3 z-[520]">
                    <RouteOverview
                      steps={routeSteps}
                      activeIndex={stepPosition?.index ?? 0}
                      onClose={() => setOverviewOpen(false)}
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5">
                <MapLegend kinds={legendKinds} />
                {hasSteps && (
                  <button
                    type="button"
                    onClick={() => setOverviewOpen((v) => !v)}
                    aria-expanded={overviewOpen}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[0.7rem] font-medium text-muted-foreground transition-colors hover:border-secondary/50 hover:text-foreground"
                  >
                    <RouteIcon className="size-3" />
                    {overviewOpen ? "Hide steps" : `${routeSteps.length} steps`}
                  </button>
                )}
              </div>
            </div>

            {/* Sheet / side panel */}
            <BottomSheet
              emergency={emergency}
              summary={
                hasSteps ? (
                  <EtaStrip
                    etaSeconds={etaSeconds}
                    arrivalAt={arrivalAt}
                    remainingMeters={routeRemainingMeters}
                    speedKmh={speedKmh}
                    traffic={traffic}
                  />
                ) : (
                  <NavStats
                    etaSeconds={navEta}
                    remainingMeters={nav.remainingMeters}
                    speedKmh={speedKmh}
                    safetyScore={safetyScore}
                    tone={tone.text}
                  />
                )
              }
            >
              <div className="space-y-4 pt-2">
                {/* Progress */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Journey progress</span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        emergency
                          ? "bg-[linear-gradient(90deg,#F43F5E,#EC4899)]"
                          : "bg-[linear-gradient(90deg,#A855F7,#EC4899)]"
                      }`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.7rem] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3 text-secondary" />
                      <span className="line-clamp-1">
                        {journey.startLocation?.address}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Flag className="size-3 text-secondary" />
                      <span className="line-clamp-1">
                        {journey.destination?.address}
                      </span>
                    </span>
                  </div>
                  <p className="mt-2 inline-flex items-center gap-1 text-[0.7rem] text-muted-foreground">
                    <Radar className="size-3 text-secondary" />
                    {lastSync
                      ? `Synced ${formatAgo(syncAgeMs ?? 0)}`
                      : "Syncing location…"}
                  </p>
                </div>

                {/* Speed. The dial is scaled to the journey's travel mode,
                    not to a posted limit — SHEild receives none. */}
                <div className="rounded-xl border border-border bg-input/25 p-3">
                  <SpeedGauge
                    advisory={speedAdvisory}
                    travelMode={journey.travelMode}
                  />
                </div>

                {/* Live conditions */}
                <div className="grid grid-cols-2 gap-2.5">
                  <Tile
                    icon={<ShieldCheck className="size-3.5" />}
                    label="Current risk"
                    value={liveRisk ?? "—"}
                    valueClass={tone.text}
                  />
                  <Tile
                    icon={<CloudSun className="size-3.5" />}
                    label="Weather"
                    value={
                      live?.weather
                        ? `${live.weather.description}${
                            live.weather.temperatureC != null
                              ? ` · ${Math.round(live.weather.temperatureC)}°C`
                              : ""
                          }`
                        : "Unavailable"
                    }
                  />
                </div>

                {/* Journey Safety Score: rates this journey end to end, from
                    the hour, the community's reports along this route, the
                    weather, the travel mode, its length and who is watching.
                    Shows its own arithmetic. */}
                <JourneySafetyCard safety={journeySafety} />

                {/* Predictive AI: rates this moment, continuously, from the
                    live device signals. The route-level analysis below rates
                    the route and is unchanged. */}
                <PredictiveRiskCard assessment={assessment} compact />

                {/* AI journey companion */}
                {live && (
                  <div className="rounded-xl border border-primary/30 bg-primary/10 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-secondary">
                        <Sparkles className="size-3.5" />
                        AI journey companion
                      </p>
                      <span className="text-[0.65rem] text-muted-foreground">
                        {Math.round(live.confidence)}% confidence
                      </span>
                    </div>

                    {live.headline && (
                      <p className="mt-2 text-sm font-medium text-foreground">
                        {live.headline}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.65rem] font-semibold ring-1 ${tone.bg} ${tone.text} ${tone.ring}`}
                      >
                        {live.riskLevel} risk
                      </span>
                      {nearestSafePlace && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-input/30 px-2 py-0.5 text-[0.65rem] text-muted-foreground">
                          {nearestSafePlace.type} {formatDistance(nearestSafePlace.meters)} away
                        </span>
                      )}
                      {guardians.length === 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[0.65rem] text-amber-200">
                          No guardian is watching this journey
                        </span>
                      )}
                    </div>

                    {live.recommendations?.length > 0 && (
                      <ul className="mt-2.5 space-y-1.5">
                        {live.recommendations.slice(0, 3).map((rec) => (
                          <li
                            key={rec}
                            className="flex items-start gap-2 text-xs text-muted-foreground"
                          >
                            <span className="mt-1 size-1 shrink-0 rounded-full bg-secondary" />
                            {rec}
                          </li>
                        ))}
                      </ul>
                    )}

                    {live.reasons?.length > 0 && (
                      <details className="mt-2.5 group">
                        <summary className="cursor-pointer list-none text-[0.65rem] font-medium text-secondary transition-colors hover:text-foreground">
                          Why this rating?
                        </summary>
                        <ul className="mt-1.5 space-y-1">
                          {live.reasons.map((reason) => (
                            <li key={reason.label} className="text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">
                                {reason.label}:
                              </span>{" "}
                              {reason.detail}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}

                {/* Emergency response */}
                {emergency && (
                  <div className="space-y-3">
                    <AcknowledgementStatus
                      acknowledged={acknowledged}
                      guardiansOnline={guardiansOnline}
                    />

                    <div className="space-y-2">
                      <h2 className="text-[0.65rem] font-semibold uppercase tracking-wide text-rose-200">
                        Nearest help
                      </h2>
                      <EmergencyHelpCard
                        kind="police"
                        place={nearestPolice}
                        tel="100"
                        fromLat={livePosition?.lat}
                        fromLng={livePosition?.lng}
                      />
                      <EmergencyHelpCard
                        kind="hospital"
                        place={nearestHospital}
                        tel="108"
                        fromLat={livePosition?.lat}
                        fromLng={livePosition?.lng}
                      />
                    </div>

                    <RecordingPlaceholder
                      armed={captureArmed}
                      onToggle={toggleCapture}
                    />

                    <EvidenceTimeline entries={evidence} />
                  </div>
                )}

                {/* Routes */}
                {routes.length > 1 && (
                  <Section title={`Routes (${routes.length})`}>
                    <RouteCards
                      routes={routes}
                      recommendedIndex={recommendedIndex}
                      selectedIndex={activeIndex}
                      onSelect={setSelectedRoute}
                    />
                  </Section>
                )}

                {/* Live journey timeline (Module 1).
                    Capped to the most recent entries with a "show earlier"
                    toggle — a long journey produces enough events to bury the
                    panels below it. */}
                <Section title="Journey timeline">
                  <JourneyTimeline
                    journeyId={journey._id}
                    collapseAfter={6}
                  />
                </Section>

                {/* Incident reporting (Module 4), attached to this journey so
                    it lands on the timeline and in the summary. */}
                <Section title="Spotted something?">
                  <button
                    type="button"
                    onClick={() => setReportingIncident(true)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-sm font-medium text-amber-300 transition-colors hover:bg-amber-400/20"
                  >
                    <AlertTriangle className="size-4" />
                    Report an incident
                  </button>
                  <p className="mt-2 text-[0.68rem] leading-relaxed text-muted-foreground">
                    Reports help other travellers and appear on the community map.
                  </p>
                </Section>

                {/* Nearby */}
                <Section title="Nearby services">
                  <NearbyServices
                    groups={nearbyGroups}
                    highlight={
                      emergency ? (["police", "hospital"] as NearbyKind[]) : undefined
                    }
                  />
                </Section>

                {/* Guardians */}
                <Section title={`Guardian status (${guardians.length})`}>
                  {/* Whether anyone is actually watching was previously
                      unknowable — the portal was polled and nothing reported
                      back. Presence and acknowledgement now answer it. */}
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ring-1 ${
                        guardiansOnline > 0
                          ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/40"
                          : "bg-muted/30 text-muted-foreground ring-border"
                      }`}
                    >
                      <ShieldCheck className="size-3" />
                      {guardiansOnline > 0
                        ? `${guardiansOnline} watching now`
                        : "Nobody watching right now"}
                    </span>
                    {acknowledged && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary/10 px-2.5 py-1 text-[0.65rem] font-semibold text-secondary ring-1 ring-secondary/40">
                        <CheckCircle2 className="size-3" />
                        {acknowledged.name} acknowledged
                      </span>
                    )}
                  </div>

                  {guardians.length > 0 ? (
                    <div className="space-y-2">
                      {guardians.map((g) => (
                        <div
                          key={g._id}
                          className="flex items-center gap-3 rounded-xl border border-border bg-input/25 p-3"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-secondary ring-1 ring-primary/40">
                            {g.guardianName.charAt(0)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium tracking-tight">
                              {g.guardianName}
                            </p>
                            <p className="flex items-center gap-1 text-[0.7rem] text-muted-foreground">
                              <span
                                className={`size-1.5 rounded-full ${
                                  emergency ? "bg-rose-400" : "bg-emerald-400"
                                }`}
                              />
                              {g.relation} ·{" "}
                              {emergency ? "alerted" : "tracking live"}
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
                    <p className="rounded-xl border border-border bg-input/25 p-3 text-xs text-muted-foreground">
                      No guardians linked yet. Add trusted contacts so they are
                      alerted during a journey.
                    </p>
                  )}
                </Section>

                {actionError && <ErrorState message={actionError} />}

                {/* Emergency actions */}
                <div className="space-y-2.5 border-t border-border/60 pt-4">
                  <button
                    type="button"
                    onClick={completeJourney}
                    disabled={completing}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {completing ? (
                      <>
                        <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                        Confirming arrival…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="size-4" />
                        I&apos;ve arrived safely
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate("/sos")}
                    disabled={emergency}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-5 py-3 text-sm font-semibold text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-60"
                  >
                    <Siren className="size-4" />
                    {emergency ? "SOS already triggered" : "Trigger emergency SOS"}
                  </button>
                </div>
              </div>
            </BottomSheet>
          </div>

          {/* Mobile: keep content clear of the collapsed sheet */}
          <div className="h-24 lg:hidden" />
        </div>
      </main>

      {/* Hands-free control, for when the phone is in a pocket or a bag. */}
      <VoiceCommandBar />

      {arrivalOpen && (
        <ArrivalOverlay
          destination={journey.destination?.address}
          onConfirm={() => {
            setArrivalOpen(false)
            void completeJourney()
          }}
          onDismiss={() => setArrivalOpen(false)}
        />
      )}

      {reportingIncident && (
        <Suspense fallback={null}>
          <IncidentReportForm
            journeyId={journey._id}
            initialLocation={journey.currentLocation}
            onClose={() => setReportingIncident(false)}
          />
        </Suspense>
      )}
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <Sidebar />
      <main id="main" tabIndex={-1} className={`px-4 pb-10 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  )
}

function StatusPill({ emergency }: { emergency: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.7rem] font-semibold ring-1 ${
        emergency
          ? "bg-rose-500/10 text-rose-300 ring-rose-500/40"
          : "bg-secondary/10 text-secondary ring-secondary/40"
      }`}
    >
      <span className="relative flex size-1.5">
        <span
          className={`absolute inline-flex size-full animate-ping rounded-full ${
            emergency ? "bg-rose-400/70" : "bg-secondary/70"
          }`}
        />
        <span
          className={`relative inline-flex size-1.5 rounded-full ${
            emergency ? "bg-rose-400" : "bg-secondary"
          }`}
        />
      </span>
      {emergency ? "Emergency active" : "Tracking live"}
    </span>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h2 className="mb-2 text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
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
        className={`mt-1 block truncate text-sm font-semibold text-foreground ${valueClass ?? ""}`}
      >
        {value}
      </span>
    </div>
  )
}

function formatAgo(ms: number) {
  const seconds = Math.round(ms / 1000)
  if (seconds < 45) return "just now"
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return `${hours}h ago`
}
