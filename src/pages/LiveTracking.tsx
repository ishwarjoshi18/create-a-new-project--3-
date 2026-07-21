import { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  Navigation2,
  Building2,
  Cross,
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
import { NotificationCenter } from "@/components/sheild/notification-center"
import { PredictiveRiskCard } from "@/components/sheild/predictive-risk-card"
import { VoiceCommandBar } from "@/components/sheild/voice-command-bar"
import { ConnectionPill } from "@/components/sheild/live-alert-feed"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import {
  buildInstruction,
  computeNavState,
  estimateEta,
  toKmh,
} from "@/lib/navigation"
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
  isEscalation,
  usePredictiveRisk,
  type PredictiveInput,
  type RiskLevel,
} from "@/lib/predictive"
import { useVoiceCommand } from "@/lib/voice-commands"
import { reverseGeocode } from "@/lib/geo"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { TravelModeBadge } from "@/components/sheild/travel-mode"
import { distanceBetween, formatDistance, formatDuration, getCurrentLocation } from "@/lib/geo"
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

export default function LiveTrackingPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()

  const [completing, setCompleting] = useState(false)
  const [actionError, setActionError] = useState("")
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const [syncError, setSyncError] = useState("")
  const [now, setNow] = useState(() => Date.now())
  const [selectedRoute, setSelectedRoute] = useState<number | null>(null)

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
  const activeIndex = selectedRoute ?? recommendedIndex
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
  const mapControls = useRef<MapControls | null>(null)

  // Live sensors. The geolocation watch reuses the permission tracking already
  // holds, so this adds no second prompt.
  const telemetry = useGeoTelemetry(!!journeyId)
  const battery = useBattery()
  const network = useNetwork()

  useEffect(() => setVoiceOn(!isMuted()), [])

  const activePolyline = activeRoute?.polyline || journey?.polyline || ""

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

  const speedKmh = toKmh(telemetry.speedMps)

  const navEta = useMemo(
    () =>
      estimateEta({
        remainingMeters: nav.remainingMeters,
        speedMps: telemetry.speedMps,
        routeDurationSeconds: activeRoute?.durationValue ?? journey?.durationSeconds,
        routeDistanceMeters: activeRoute?.distanceValue ?? journey?.distanceMeters,
      }),
    [nav.remainingMeters, telemetry.speedMps, activeRoute, journey],
  )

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

  useEffect(() => {
    if (!voiceOn || !journeyId) return
    if (instruction.kind === "straight" && instruction.distanceMeters == null) return
    speak(instruction.speech)
  }, [voiceOn, journeyId, instruction])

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

  // Remaining time, scaled from the route's own total duration by how much of
  // the distance is left. Marked as an estimate because it assumes steady pace.
  const totalDurationSeconds =
    activeRoute?.durationValue ?? journey.durationSeconds ?? 0
  const remainingSeconds =
    totalDurationSeconds > 0 ? Math.round(totalDurationSeconds * (1 - progress / 100)) : 0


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
      <NotificationCenter topOffset="top-20 lg:top-24" />

      <main className={`px-4 pb-4 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-7xl">
          {/* Emergency banner */}
          {emergency && (
            <div className="mb-4 flex items-start gap-3 rounded-2xl border border-rose-500/50 bg-rose-500/10 p-4">
              <span className="relative mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-rose-500/20">
                <span className="absolute inset-0 animate-pulse-ring rounded-xl bg-rose-500/30" />
                <Siren className="relative size-4 text-rose-300" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-rose-100">
                  Emergency mode active
                </p>
                <p className="text-xs text-rose-200/80">
                  Your guardians have been alerted and are tracking your live
                  location. The nearest police station and hospital are
                  highlighted below.
                </p>
              </div>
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
                  className="h-full w-full"
                />

                {/* Turn banner */}
                <div className="pointer-events-none absolute inset-x-3 top-3 z-[500]">
                  <TurnBanner
                    instruction={instruction}
                    currentRoad={currentRoad}
                    offRoute={nav.offRoute}
                    emergency={emergency}
                  />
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
              </div>
              <div className="border-t border-border/60 px-4 py-2.5">
                <MapLegend kinds={legendKinds} />
              </div>
            </div>

            {/* Sheet / side panel */}
            <BottomSheet
              emergency={emergency}
              summary={
                <NavStats
                  etaSeconds={navEta}
                  remainingMeters={nav.remainingMeters}
                  speedKmh={speedKmh}
                  safetyScore={safetyScore}
                  tone={tone.text}
                />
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

                {/* Predictive AI: rates this moment, continuously, from the
                    live signals. The route-level analysis below rates the
                    route and is unchanged. */}
                <PredictiveRiskCard assessment={assessment} />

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

                {/* Emergency shortcuts */}
                {emergency && (nearestPolice || nearestHospital) && (
                  <div className="space-y-2">
                    <h2 className="text-[0.65rem] font-semibold uppercase tracking-wide text-rose-200">
                      Nearest help
                    </h2>
                    {nearestPolice && (
                      <EmergencyPlace
                        icon={<Building2 className="size-4" />}
                        color="#60A5FA"
                        name={nearestPolice.name}
                        address={nearestPolice.address}
                        lat={nearestPolice.latitude}
                        lng={nearestPolice.longitude}
                      />
                    )}
                    {nearestHospital && (
                      <EmergencyPlace
                        icon={<Cross className="size-4" />}
                        color="#F87171"
                        name={nearestHospital.name}
                        address={nearestHospital.address}
                        lat={nearestHospital.latitude}
                        lng={nearestHospital.longitude}
                      />
                    )}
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
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <Sidebar />
      <main className={`px-4 pb-10 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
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

function EmergencyPlace({
  icon,
  color,
  name,
  address,
  lat,
  lng,
}: {
  icon: React.ReactNode
  color: string
  name: string
  address?: string
  lat: number | null
  lng: number | null
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
      <span
        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg"
        style={{ background: `${color}22`, color }}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{name}</p>
        {address && (
          <p className="truncate text-xs text-muted-foreground">{address}</p>
        )}
      </div>
      {lat != null && lng != null && (
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded-lg border border-rose-400/40 p-1.5 text-rose-200 transition-colors hover:bg-rose-500/20"
          aria-label={`Directions to ${name}`}
        >
          <Navigation2 className="size-3.5" />
        </a>
      )}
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
