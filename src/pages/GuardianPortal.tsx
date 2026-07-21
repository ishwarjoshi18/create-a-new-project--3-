import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  ShieldCheck,
  Users,
  Radar,
  Siren,
  Phone,
  Mail,
  MapPin,
  Flag,
  Clock,
  Route as RouteIcon,
  CheckCircle2,
  LogOut,
  RefreshCw,
  HeartHandshake,
  CircleDot,
  Gauge,
  Wifi,
  WifiOff,
  AlertTriangle,
  Navigation2,
  Building2,
  Cross,
  Timer,
  BatteryLow,
  Signal,
  Satellite,
  Brain,
} from "lucide-react"

import { Particles } from "@/components/sheild/particles"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { TravelModeBadge } from "@/components/sheild/travel-mode"
import {
  MapView,
  MapLegend,
  pointMarker,
  nearbyMarkers,
  type MapMarker,
} from "@/components/sheild/map-view"
import { RiskBadge, riskTone } from "@/components/sheild/journey-panels"
import { NotificationCenter } from "@/components/sheild/notification-center"
import { NotificationInbox } from "@/components/sheild/notification-inbox"
import { LiveAlertFeed, ConnectionPill, type LiveAlert } from "@/components/sheild/live-alert-feed"
import {
  EmergencyHistory,
  GuardianJourneyHistory,
} from "@/components/sheild/guardian-history"
import { computeNavState } from "@/lib/navigation"
import { notify, resetOnce, type NotificationTone } from "@/lib/notifications"
import { UNAUTHORIZED_EVENT, api } from "@/lib/api"
import {
  getGuardian,
  isGuardianAuthenticated,
} from "@/lib/auth"
import { recogniseDevice, secureLogout } from "@/lib/session"
import {
  RT,
  RT_SEND,
  useRealtime,
  useRealtimeEvent,
  type RealtimeAlert,
  type RealtimeLocation,
  type RealtimeTelemetry,
} from "@/lib/realtime"
import { useAsync } from "@/lib/hooks"
import { distanceBetween, formatDistance, formatDuration } from "@/lib/geo"
import type { Journey, LocationPoint } from "@/lib/types"

// Fallback poll. With the socket connected, every change arrives as an event,
// so this backs off to a slow reconciliation pass instead of being the
// mechanism that keeps the dashboard current.
const REFRESH_MS = 20000
const REFRESH_REALTIME_MS = 120000

// The feed is a session record, not an archive.
const MAX_ALERTS = 40

export default function GuardianPortalPage() {
  const navigate = useNavigate()
  const [ready, setReady] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const guardian = getGuardian()

  useEffect(() => {
    if (!isGuardianAuthenticated()) {
      navigate("/guardian/login", { replace: true })
      return
    }
    recogniseDevice("guardian")
    setReady(true)
  }, [navigate])

  // A rejected guardian token must not leave a stale dashboard on screen.
  useEffect(() => {
    function onUnauthorized(event: Event) {
      const role = (event as CustomEvent<{ role?: string }>).detail?.role
      if (role !== "guardian") return
      navigate("/guardian/login", { replace: true })
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [navigate])

  const guardianId = guardian?.guardianId

  const { data, loading, error, reload, setData } = useAsync(
    () =>
      guardianId
        ? api.getGuardianDashboard(guardianId)
        : Promise.resolve(null),
    { enabled: ready && !!guardianId },
  )

  // Drives the emergency timer and the "updated N ago" freshness label.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // ==========================================
  // Real-time channel
  // ==========================================
  //
  // The dashboard used to be a 20-second snapshot: a guardian could be looking
  // at a stationary dot for nineteen seconds after an SOS. Everything below is
  // additive — the REST dashboard is still the source of truth and still
  // reconciles on the poll — but journey events, live position and the
  // traveller's device telemetry now arrive the moment they happen.

  const { connected: realtime, emit: rtEmit } = useRealtime("guardian", {
    enabled: ready && !!guardianId,
  })

  const [livePosition, setLivePosition] = useState<{
    journeyId: string
    location: LocationPoint
    speedKmh: number | null
    at: number
  } | null>(null)

  const [deviceTelemetry, setDeviceTelemetry] = useState<RealtimeTelemetry | null>(
    null,
  )
  const [alerts, setAlerts] = useState<LiveAlert[]>([])
  const [acknowledgedJourney, setAcknowledgedJourney] = useState<string | null>(null)

  const alertSeqRef = useRef(0)

  // One place that records an alert: the guardian's own feed, the toast stack
  // and the notification centre all read from the same event.
  const record = useCallback(
    (
      title: string,
      body: string | undefined,
      tone: NotificationTone,
      at = Date.now(),
    ) => {
      alertSeqRef.current += 1
      setAlerts((previous) =>
        [
          { id: `${at}-${alertSeqRef.current}`, title, body, tone, at },
          ...previous,
        ].slice(0, MAX_ALERTS),
      )
    },
    [],
  )

  useRealtimeEvent<{ journey: Journey }>(
    "guardian",
    RT.JOURNEY_STARTED,
    (payload) => {
      if (!payload.journey) return
      setLivePosition(null)
      setDeviceTelemetry(null)
      setAcknowledgedJourney(null)
      setData((previous) =>
        previous ? { ...previous, activeJourney: payload.journey } : previous,
      )
      record(
        "Journey started",
        payload.journey.destination?.address
          ? `Heading to ${payload.journey.destination.address}`
          : undefined,
        "success",
      )
      notify("journey-started", {
        title: "A journey has started",
        body: payload.journey.destination?.address,
      })
    },
  )

  useRealtimeEvent<RealtimeLocation>("guardian", RT.JOURNEY_LOCATION, (payload) => {
    if (!payload.currentLocation) return
    setLivePosition({
      journeyId: payload.journeyId ?? "",
      location: {
        latitude: payload.currentLocation.latitude,
        longitude: payload.currentLocation.longitude,
        address: payload.currentLocation.address ?? "",
      },
      speedKmh: payload.speedKmh ?? null,
      at: payload.at,
    })
  })

  useRealtimeEvent<RealtimeTelemetry>("guardian", RT.JOURNEY_TELEMETRY, (payload) => {
    setDeviceTelemetry(payload)
  })

  useRealtimeEvent<{ status: Journey["status"] }>(
    "guardian",
    RT.JOURNEY_SOS,
    (payload) => {
      setData((previous) =>
        previous?.activeJourney
          ? {
              ...previous,
              activeJourney: {
                ...previous.activeJourney,
                status: payload.status ?? "Emergency",
                isEmergency: true,
                hadEmergency: true,
              },
            }
          : previous,
      )
      record("SOS triggered", "Call them now. Their live location is on the map.", "danger")
    },
  )

  useRealtimeEvent<{ destination?: LocationPoint }>(
    "guardian",
    RT.JOURNEY_SAFE_ARRIVAL,
    (payload) => {
      setData((previous) =>
        previous ? { ...previous, activeJourney: null } : previous,
      )
      setLivePosition(null)
      record(
        "Arrived safely",
        payload.destination?.address
          ? `Reached ${payload.destination.address}`
          : "The journey is complete.",
        "success",
      )
      notify("safe-arrival", { title: "They arrived safely" })
    },
  )

  useRealtimeEvent("guardian", RT.JOURNEY_ENDED, () => {
    setData((previous) => (previous ? { ...previous, activeJourney: null } : previous))
    setLivePosition(null)
    record("Journey ended", "Location sharing for this journey has stopped.", "info")
  })

  // Alerts raised by the traveller's device: route deviation, GPS loss,
  // network loss, weather, low battery, risk escalation.
  useRealtimeEvent<RealtimeAlert>("guardian", RT.ALERT, (payload) => {
    if (payload.from === "guardian") return
    record(payload.title, payload.body, payload.severity, payload.at)
    notify("guardian-notified", {
      title: payload.title,
      body: payload.body,
      category: payload.category,
      tone: payload.severity,
    })
  })

  // Quiet poll: never flashes the skeleton over live journey data.
  useEffect(() => {
    if (!ready || !guardianId) return
    const id = setInterval(
      () => {
        api
          .getGuardianDashboard(guardianId)
          .then((fresh) => setData(fresh))
          .catch(() => {
            /* transient: the next tick retries */
          })
        setNow(Date.now())
      },
      realtime ? REFRESH_REALTIME_MS : REFRESH_MS,
    )
    return () => clearInterval(id)
  }, [ready, guardianId, setData, realtime])

  function handleLogout() {
    // Clears both sessions, the live socket and every session-scoped key.
    secureLogout()
    navigate("/guardian/login", { replace: true })
  }

  // Derived before the early return so the hook order never changes.
  const baseJourney = data?.activeJourney ?? null

  // The socket position is fresher than the last one persisted server-side,
  // so it wins until the next poll reconciles them.
  const journey = useMemo(() => {
    if (!baseJourney) return null
    if (!livePosition) return baseJourney
    if (livePosition.journeyId && livePosition.journeyId !== baseJourney._id) {
      return baseJourney
    }
    return {
      ...baseJourney,
      currentLocation: livePosition.location,
      updatedAt: new Date(livePosition.at).toISOString(),
    }
  }, [baseJourney, livePosition])

  const user = data?.user
  const emergency = journey?.status === "Emergency"

  // Projected server-side on the dashboard response. Optional, so a backend
  // that has not been redeployed yet degrades to empty lists rather than
  // throwing.
  const recentJourneys = data?.recentJourneys ?? []
  const emergencyHistory = data?.emergencyHistory ?? []

  function acknowledge() {
    if (!journey) return
    const sent = rtEmit(RT_SEND.ACKNOWLEDGE, { journeyId: journey._id })
    if (!sent) return
    setAcknowledgedJourney(journey._id)
    record("You acknowledged this journey", "They can see that you are watching.", "info")
  }

  // ==========================================
  // Derived live telemetry
  // ==========================================
  //
  // The backend stores no speed or battery field and update-location accepts
  // only coordinates, so speed is derived here from consecutive positions the
  // guardian actually receives. Battery cannot reach the guardian at all and
  // is reported as unavailable rather than guessed.

  const trailRef = useRef<{ lat: number; lng: number; at: number }[]>([])
  const [derivedSpeedKmh, setDerivedSpeedKmh] = useState<number | null>(null)

  const positionKey = journey?.currentLocation
    ? `${journey.currentLocation.latitude},${journey.currentLocation.longitude}|${journey.updatedAt ?? ""}`
    : ""

  useEffect(() => {
    const loc = journey?.currentLocation
    if (!loc?.latitude || !journey?.updatedAt) return

    const at = new Date(journey.updatedAt).getTime()
    if (Number.isNaN(at)) return

    const trail = trailRef.current
    const last = trail[trail.length - 1]
    if (last && last.at === at) return

    trail.push({ lat: loc.latitude, lng: loc.longitude, at })
    if (trail.length > 5) trail.shift()

    if (trail.length >= 2) {
      const a = trail[trail.length - 2]
      const b = trail[trail.length - 1]
      const seconds = (b.at - a.at) / 1000
      const metres = distanceBetween(
        { latitude: a.lat, longitude: a.lng },
        { latitude: b.lat, longitude: b.lng },
      )
      if (seconds > 1 && seconds < 600 && metres != null) {
        setDerivedSpeedKmh(Math.round((metres / seconds) * 3.6))
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionKey])

  // Freshness stands in for the traveller's connection: if updates stop
  // arriving, their device is offline or has lost GPS.
  const lastUpdateMs = journey?.updatedAt
    ? new Date(journey.updatedAt).getTime()
    : null
  const updateAgeSeconds =
    lastUpdateMs != null ? Math.max(0, Math.round((now - lastUpdateMs) / 1000)) : null
  const connectionHealthy = updateAgeSeconds != null && updateAgeSeconds < 120

  // Route deviation, computed from the same stored polyline the user follows.
  const guardianNav = useMemo(() => {
    if (!journey?.polyline || !journey.currentLocation?.latitude) return null
    return computeNavState(journey.polyline, {
      lat: journey.currentLocation.latitude,
      lng: journey.currentLocation.longitude,
    })
  }, [journey])

  const deviated = !!guardianNav?.offRoute

  // Speed reported by the device itself beats speed inferred from two saved
  // positions, so the socket value wins whenever it is available.
  const liveSpeedKmh =
    deviceTelemetry?.speedKmh ?? livePosition?.speedKmh ?? derivedSpeedKmh

  const guardianEta = useMemo(() => {
    if (!guardianNav || !journey) return null
    const total = journey.distanceMeters || guardianNav.remainingMeters
    const duration = journey.durationSeconds
    if (!duration || !total) return null
    return Math.round(guardianNav.remainingMeters * (duration / total))
  }, [guardianNav, journey])

  // How long the emergency has been running.
  const emergencyStartedAt = journey?.emergencyTime
    ? new Date(journey.emergencyTime).getTime()
    : null
  const emergencySeconds =
    emergencyStartedAt != null
      ? Math.max(0, Math.round((now - emergencyStartedAt) / 1000))
      : null

  // ==========================================
  // Guardian-side notifications
  // ==========================================

  useEffect(() => {
    if (emergency) {
      const raised = notify("sos-triggered", {
        title: `${user?.fullName ?? "Your linked user"} triggered an SOS`,
        body: "Call them now. Their live location is on the map.",
        once: true,
      })
      if (raised) record(raised.title, raised.body, "danger")
    } else {
      resetOnce("sos-triggered")
    }
  }, [emergency, user?.fullName, record])

  useEffect(() => {
    if (deviated) {
      const raised = notify("off-route", {
        title: "They have left the planned route",
        body: "Their position no longer matches the route they set out on.",
        once: true,
      })
      if (raised) record(raised.title, raised.body, "warning")
    } else {
      resetOnce("off-route")
    }
  }, [deviated, record])

  useEffect(() => {
    if (updateAgeSeconds != null && !connectionHealthy) {
      const raised = notify("no-internet", {
        title: "Live updates have stopped",
        body: "Their device may be offline or out of signal.",
        once: true,
      })
      if (raised) record(raised.title, raised.body, "warning")
    } else if (connectionHealthy) {
      resetOnce("no-internet")
    }
  }, [connectionHealthy, updateAgeSeconds, record])

  const markers: MapMarker[] = useMemo(
    () =>
      journey
        ? ([
            pointMarker(journey.startLocation, "start", "Journey start"),
            pointMarker(journey.destination, "destination", "Destination"),
            journey.currentLocation?.latitude
              ? pointMarker(
                  journey.currentLocation,
                  "current",
                  user?.fullName ?? "Live position",
                )
              : null,
            ...nearbyMarkers(
              emergency
                ? [
                    {
                      kind: "police",
                      places: (journey.nearbyPolice ?? []).slice(0, 1),
                    },
                    {
                      kind: "hospital",
                      places: (journey.nearbyHospitals ?? []).slice(0, 1),
                    },
                  ]
                : [],
            ),
          ].filter(Boolean) as MapMarker[])
        : [],
    [journey, emergency, user?.fullName],
  )

  if (!ready) return <PageLoader />

  const totalMeters = journey
    ? distanceBetween(journey.startLocation, journey.destination)
    : null
  const remainingMeters = journey?.currentLocation?.latitude
    ? distanceBetween(journey.currentLocation, journey.destination)
    : totalMeters
  const progress =
    totalMeters && remainingMeters != null && totalMeters > 0
      ? Math.max(0, Math.min(100, Math.round((1 - remainingMeters / totalMeters) * 100)))
      : 0


  return (
    <div
      className={`relative isolate min-h-screen overflow-x-hidden ${
        emergency ? "bg-[#170a17]" : "bg-background"
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div
          className={`absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full blur-3xl ${
            emergency
              ? "bg-[radial-gradient(circle,rgba(244,63,94,0.35),transparent_60%)]"
              : "bg-[radial-gradient(circle,rgba(168,85,247,0.35),transparent_60%)]"
          }`}
        />
        <div
          className="absolute -right-32 top-20 size-[30rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.28),transparent_60%)] blur-3xl"
          style={{ animationDelay: "5s" }}
        />
      </div>
      <Particles count={12} />
      <NotificationCenter topOffset="top-4" />

      <main id="main" tabIndex={-1} className="px-4 py-8 sm:px-6">
        <div className="mx-auto max-w-6xl">
          {/* Header */}
          <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl glass px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_24px_-6px_rgba(168,85,247,0.95)]">
                <HeartHandshake className="size-5 text-white" />
              </span>
              <div>
                <p className="text-lg font-semibold tracking-tight">
                  Guardian portal
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  {guardian?.guardianId}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <ConnectionPill connected={realtime} />
              <NotificationInbox />
              <button
                type="button"
                onClick={reload}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary/5 px-3.5 py-2 text-xs font-medium text-secondary transition-colors hover:bg-secondary/15 disabled:opacity-60"
              >
                <RefreshCw
                  className={`size-3.5 ${loading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-200"
              >
                <LogOut className="size-3.5" />
                Sign out
              </button>
            </div>
          </header>

          {/* Emergency banner */}
          {emergency && (
            <div className="mt-4 flex items-start gap-3 rounded-2xl border border-rose-500/50 bg-rose-500/10 p-4">
              <span className="relative mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/20">
                <span className="absolute inset-0 animate-pulse-ring rounded-xl bg-rose-500/30" />
                <Siren className="relative size-4 text-rose-300" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-rose-100">
                  {user?.fullName ?? "Your linked user"} has triggered an SOS
                </p>
                <p className="mt-0.5 text-xs text-rose-200/80">
                  Their live location is on the map below. Call them now.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {emergencySeconds != null && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/50 bg-rose-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-rose-100">
                    <Timer className="size-3.5" />
                    {formatClock(emergencySeconds)}
                  </span>
                )}
                {user?.phone && (
                  <a
                    href={`tel:${user.phone}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white transition-transform hover:scale-105"
                  >
                    <Phone className="size-3.5" />
                    Call now
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Emergency response: nearest help with one-tap call and directions */}
          {emergency && journey && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <HelpCard
                icon={<Building2 className="size-4" />}
                color="#60A5FA"
                label="Nearest police"
                place={journey.nearbyPolice?.[0]}
                tel="100"
              />
              <HelpCard
                icon={<Cross className="size-4" />}
                color="#F87171"
                label="Nearest hospital"
                place={journey.nearbyHospitals?.[0]}
                tel="108"
              />
            </div>
          )}

          {/* Route deviation */}
          {!emergency && deviated && (
            <div className="mt-4 flex items-start gap-3 rounded-2xl border border-amber-400/50 bg-amber-400/10 p-4">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-300" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-amber-100">
                  {user?.fullName?.split(" ")[0] ?? "They"} has left the planned route
                </p>
                <p className="mt-0.5 text-xs text-amber-200/80">
                  Currently {formatDistance(guardianNav?.match?.offRouteMeters ?? 0)}{" "}
                  away from the route they set out on. This can simply mean a
                  detour — consider checking in.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="mt-4">
              <ErrorState message={error} onRetry={reload} />
            </div>
          )}

          {/* Stats */}
          <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              icon={<Users className="size-4" />}
              label="Connected users"
              value={user ? "1" : "0"}
              loading={loading && !data}
            />
            <Stat
              icon={<Radar className="size-4" />}
              label="Active journeys"
              value={journey ? "1" : "0"}
              loading={loading && !data}
            />
            <Stat
              icon={<CircleDot className="size-4" />}
              label="Live status"
              value={emergency ? "Emergency" : journey ? "Travelling" : "Idle"}
              valueClass={
                emergency
                  ? "text-rose-300"
                  : journey
                    ? "text-secondary"
                    : undefined
              }
              loading={loading && !data}
            />
            <Stat
              icon={<ShieldCheck className="size-4" />}
              label="Your relation"
              value={guardian?.relation ?? "—"}
              loading={false}
            />
          </section>

          {loading && !data ? (
            <div className="mt-4 grid gap-4 lg:grid-cols-3">
              <CardSkeleton className="h-72 lg:col-span-2" />
              <CardSkeleton className="h-72" />
            </div>
          ) : (
            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
              {/* Journey / map */}
              <div className="space-y-4">
                {journey ? (
                  <>
                    <div className="overflow-hidden rounded-2xl glass">
                      <div className="relative h-[42vh] min-h-[280px] w-full">
                        <MapView
                          markers={markers}
                          polyline={journey.polyline}
                          emergency={emergency}
                          follow={emergency}
                          className="h-full w-full"
                        />
                        {emergency && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 animate-pulse bg-rose-500/10"
                          />
                        )}
                      </div>
                      <div className="border-t border-border/60 px-4 py-2.5">
                        <MapLegend
                          kinds={
                            emergency
                              ? ["start", "destination", "current", "police", "hospital"]
                              : ["start", "destination", "current"]
                          }
                        />
                      </div>
                    </div>

                    {/* Journey timeline */}
                    <div className="rounded-2xl glass p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                          Journey timeline
                        </h2>
                        <div className="flex items-center gap-2">
                          <TravelModeBadge mode={journey.travelMode} />
                          <RiskBadge risk={journey.riskLevel} />
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                          <span>Progress</span>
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
                      </div>

                      <ol className="mt-5 space-y-4">
                        <TimelineStep
                          icon={<MapPin className="size-3.5" />}
                          title="Departed"
                          detail={journey.startLocation?.address}
                          time={formatTime(journey.startedAt)}
                          done
                        />
                        <TimelineStep
                          icon={<Radar className="size-3.5" />}
                          title={
                            journey.currentLocation?.address
                              ? "Last known location"
                              : "Awaiting first location"
                          }
                          detail={journey.currentLocation?.address}
                          time={
                            journey.updatedAt ? formatTime(journey.updatedAt) : undefined
                          }
                          done={!!journey.currentLocation?.latitude}
                          active
                        />
                        {emergency && (
                          <TimelineStep
                            icon={<Siren className="size-3.5" />}
                            title="Emergency SOS triggered"
                            detail="Guardians alerted"
                            time={
                              journey.emergencyTime
                                ? formatTime(journey.emergencyTime)
                                : undefined
                            }
                            done
                            danger
                          />
                        )}
                        <TimelineStep
                          icon={<Flag className="size-3.5" />}
                          title="Destination"
                          detail={journey.destination?.address}
                          done={false}
                        />
                      </ol>

                      <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-border/60 pt-4 sm:grid-cols-4">
                        <Metric
                          icon={<RouteIcon className="size-3.5" />}
                          label="Distance"
                          value={journey.routeDistance || "—"}
                        />
                        <Metric
                          icon={<Clock className="size-3.5" />}
                          label="Est. time"
                          value={journey.estimatedDuration || "—"}
                        />
                        <Metric
                          icon={<Flag className="size-3.5" />}
                          label="Remaining"
                          value={
                            remainingMeters != null
                              ? formatDistance(remainingMeters)
                              : "—"
                          }
                        />
                        <Metric
                          icon={<ShieldCheck className="size-3.5" />}
                          label="Safety"
                          value={
                            journey.safetyScore ? `${journey.safetyScore}/100` : "—"
                          }
                          valueClass={riskTone(journey.riskLevel).text}
                        />
                      </div>

                      {/* Live telemetry the guardian can actually rely on */}
                      <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-border/60 pt-4 sm:grid-cols-4">
                        <Metric
                          icon={<Gauge className="size-3.5" />}
                          label="Speed"
                          value={
                            liveSpeedKmh != null ? `${Math.round(liveSpeedKmh)} km/h` : "—"
                          }
                        />
                        <Metric
                          icon={<Clock className="size-3.5" />}
                          label="Live ETA"
                          value={guardianEta != null ? formatDuration(guardianEta) : "—"}
                        />
                        <Metric
                          icon={
                            connectionHealthy ? (
                              <Wifi className="size-3.5" />
                            ) : (
                              <WifiOff className="size-3.5" />
                            )
                          }
                          label="Connection"
                          value={connectionHealthy ? "Live" : "No updates"}
                          valueClass={
                            connectionHealthy ? "text-emerald-300" : "text-amber-300"
                          }
                        />
                        <Metric
                          icon={<Radar className="size-3.5" />}
                          label="Last update"
                          value={
                            updateAgeSeconds != null
                              ? formatAgo(updateAgeSeconds)
                              : "—"
                          }
                        />
                      </div>

                      {/* Device telemetry. The REST contract carries
                          coordinates only, so these reach the guardian over the
                          socket and are shown as unavailable when it is down
                          rather than guessed. */}
                      <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-border/60 pt-4 sm:grid-cols-4">
                        <Metric
                          icon={<BatteryLow className="size-3.5" />}
                          label="Battery"
                          value={
                            deviceTelemetry?.batteryLevel != null
                              ? `${Math.round(deviceTelemetry.batteryLevel * 100)}%${
                                  deviceTelemetry.batteryCharging ? " · charging" : ""
                                }`
                              : "Unavailable"
                          }
                          valueClass={
                            deviceTelemetry?.batteryLevel != null &&
                            deviceTelemetry.batteryLevel <= 0.2 &&
                            !deviceTelemetry.batteryCharging
                              ? "text-amber-300"
                              : undefined
                          }
                        />
                        <Metric
                          icon={<Signal className="size-3.5" />}
                          label="Their network"
                          value={
                            deviceTelemetry
                              ? deviceTelemetry.online
                                ? deviceTelemetry.effectiveType?.toUpperCase() ?? "Online"
                                : "Offline"
                              : "Unavailable"
                          }
                          valueClass={
                            deviceTelemetry && !deviceTelemetry.online
                              ? "text-rose-300"
                              : undefined
                          }
                        />
                        <Metric
                          icon={<Satellite className="size-3.5" />}
                          label="GPS"
                          value={
                            deviceTelemetry
                              ? deviceTelemetry.gpsHealthy
                                ? "Locked"
                                : "Lost"
                              : "Unavailable"
                          }
                          valueClass={
                            deviceTelemetry && !deviceTelemetry.gpsHealthy
                              ? "text-amber-300"
                              : undefined
                          }
                        />
                        <Metric
                          icon={<Brain className="size-3.5" />}
                          label="AI risk"
                          value={deviceTelemetry?.riskLevel ?? "Unavailable"}
                          valueClass={
                            deviceTelemetry?.riskLevel === "CRITICAL"
                              ? "text-rose-300"
                              : deviceTelemetry?.riskLevel === "HIGH"
                                ? "text-orange-300"
                                : deviceTelemetry?.riskLevel === "MEDIUM"
                                  ? "text-amber-300"
                                  : undefined
                          }
                        />
                      </div>

                      <p className="mt-2 text-[0.65rem] text-muted-foreground">
                        {realtime
                          ? "Speed, battery, network, GPS health and the live AI risk rating stream directly from their device."
                          : "Real-time link is down, so speed is derived from successive saved locations and device telemetry is unavailable."}
                      </p>

                      {/* Acknowledgement closes the loop the traveller was
                          previously missing: whether anyone had actually seen
                          their journey. */}
                      <button
                        type="button"
                        onClick={acknowledge}
                        disabled={!realtime || acknowledgedJourney === journey._id}
                        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-4 py-2.5 text-sm font-medium text-secondary transition-colors hover:bg-secondary/15 disabled:opacity-55 disabled:hover:bg-secondary/5"
                      >
                        <CheckCircle2 className="size-4" />
                        {acknowledgedJourney === journey._id
                          ? "You've acknowledged this journey"
                          : realtime
                            ? "Acknowledge — let them know you're watching"
                            : "Acknowledgement needs the real-time link"}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="rounded-2xl glass p-8 text-center">
                    <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/40">
                      <CheckCircle2 className="size-7 text-emerald-300" />
                    </span>
                    <h2 className="mt-4 text-lg font-semibold tracking-tight">
                      No active journey
                    </h2>
                    <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                      {user?.fullName ?? "The person you protect"} isn&apos;t
                      travelling right now. You&apos;ll see their live route here
                      the moment a journey starts, and you&apos;ll be alerted
                      instantly if they trigger an SOS.
                    </p>
                    <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                      <CheckCircle2 className="size-3.5" />
                      Safe · last checked {formatTime(new Date(now).toISOString())}
                    </p>
                  </div>
                )}
              </div>

              {/* Linked user */}
              <div className="space-y-4">
                <EmergencyHistory records={emergencyHistory} />

                <GuardianJourneyHistory journeys={recentJourneys} />

                <LiveAlertFeed
                  alerts={alerts}
                  connected={realtime}
                  emptyHint={
                    realtime
                      ? "Connected. Journey start, route deviation, GPS or network loss, weather, low battery, SOS and safe arrival will appear here the moment they happen."
                      : "Real-time link is down — the dashboard is falling back to polling, so alerts may lag by up to two minutes."
                  }
                />

                <section className="rounded-2xl glass p-5">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    Linked user
                  </h2>

                  {user ? (
                    <div className="mt-4">
                      <div className="flex items-center gap-3">
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#A855F7,#EC4899)] text-base font-semibold text-white">
                          {initialsOf(user.fullName)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold tracking-tight">
                            {user.fullName}
                          </p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {user.sheildId}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 space-y-2">
                        <ContactRow
                          icon={<Phone className="size-3.5" />}
                          value={user.phone}
                          href={`tel:${user.phone}`}
                        />
                        <ContactRow
                          icon={<Mail className="size-3.5" />}
                          value={user.email}
                          href={`mailto:${user.email}`}
                        />
                      </div>

                      <div className="mt-4 rounded-xl border border-border bg-input/25 p-3">
                        <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
                          Safe arrival status
                        </p>
                        <p
                          className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${
                            emergency
                              ? "text-rose-300"
                              : journey
                                ? "text-secondary"
                                : "text-emerald-300"
                          }`}
                        >
                          {emergency ? (
                            <>
                              <Siren className="size-4" />
                              Emergency in progress
                            </>
                          ) : journey ? (
                            <>
                              <Radar className="size-4" />
                              Journey in progress
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="size-4" />
                              Arrived safely
                            </>
                          )}
                        </p>
                      </div>

                      {user.phone && (
                        <a
                          href={`tel:${user.phone}`}
                          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-white shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
                        >
                          <Phone className="size-4" />
                          Call {user.fullName.split(" ")[0]}
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-muted-foreground">
                      No linked user found for this guardian account.
                    </p>
                  )}
                </section>

                {/* Guardian profile */}
                <section className="rounded-2xl glass p-5">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    Your guardian profile
                  </h2>
                  <dl className="mt-3 space-y-2.5 text-sm">
                    <Row label="Name" value={guardian?.guardianName ?? "—"} />
                    <Row label="Guardian ID" value={guardian?.guardianId ?? "—"} mono />
                    <Row label="Relation" value={guardian?.relation ?? "—"} />
                    <Row
                      label="Protecting"
                      value={user?.sheildId ?? guardian?.sheildId ?? "—"}
                      mono
                    />
                  </dl>
                  <p className="mt-3 text-[0.7rem] leading-relaxed text-muted-foreground">
                    Each guardian account protects one SHEild user. To watch over
                    someone else, they can add you from their Guardian Circle.
                  </p>
                </section>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

function initialsOf(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("")
}

function formatClock(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

function formatAgo(seconds: number) {
  if (seconds < 45) return "just now"
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.round(minutes / 60)}h ago`
}

function HelpCard({
  icon,
  color,
  label,
  place,
  tel,
}: {
  icon: React.ReactNode
  color: string
  label: string
  place?: { name: string; address?: string; latitude: number | null; longitude: number | null }
  tel: string
}) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl"
        style={{ background: `${color}22`, color }}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.65rem] uppercase tracking-wide text-rose-200/80">
          {label}
        </p>
        <p className="truncate text-sm font-medium text-foreground">
          {place?.name ?? "No nearby record"}
        </p>
        {place?.address && (
          <p className="truncate text-xs text-muted-foreground">{place.address}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
        <a
          href={`tel:${tel}`}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 px-2 py-1 text-[0.65rem] font-semibold text-rose-100 transition-colors hover:bg-rose-500/20"
        >
          <Phone className="size-3" />
          {tel}
        </a>
        {place?.latitude != null && place?.longitude != null && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`Directions to ${place.name}`}
            className="inline-flex items-center justify-center rounded-lg border border-rose-400/50 p-1.5 text-rose-100 transition-colors hover:bg-rose-500/20"
          >
            <Navigation2 className="size-3" />
          </a>
        )}
      </div>
    </div>
  )
}

function formatTime(iso?: string) {
  if (!iso) return undefined
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function Stat({
  icon,
  label,
  value,
  valueClass,
  loading,
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueClass?: string
  loading: boolean
}) {
  return (
    <div className="rounded-2xl glass p-4">
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      {loading ? (
        <div className="mt-2.5 h-6 w-14 animate-pulse rounded-md bg-muted/40" />
      ) : (
        <p
          className={`mt-1.5 truncate text-xl font-semibold tracking-tight text-foreground ${
            valueClass ?? ""
          }`}
        >
          {value}
        </p>
      )}
    </div>
  )
}

function TimelineStep({
  icon,
  title,
  detail,
  time,
  done,
  active,
  danger,
}: {
  icon: React.ReactNode
  title: string
  detail?: string
  time?: string
  done: boolean
  active?: boolean
  danger?: boolean
}) {
  return (
    <li className="relative flex gap-3 pl-1">
      <span
        className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ring-1 ${
          danger
            ? "bg-rose-500/20 text-rose-300 ring-rose-500/50"
            : done
              ? "bg-primary/20 text-secondary ring-primary/50"
              : "bg-muted/30 text-muted-foreground ring-border"
        }`}
      >
        {active && (
          <span className="absolute inset-0 size-7 animate-pulse-ring rounded-full bg-secondary/25" />
        )}
        <span className="relative">{icon}</span>
      </span>
      <div className="min-w-0 flex-1 pb-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
          {title}
          {time && (
            <span className="text-[0.7rem] font-normal text-muted-foreground">
              {time}
            </span>
          )}
        </p>
        {detail && (
          <p className="truncate text-xs text-muted-foreground">{detail}</p>
        )}
      </div>
    </li>
  )
}

function Metric({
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
    <div className="min-w-0">
      <span className="flex items-center gap-1 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      <span
        className={`mt-0.5 block truncate text-sm font-semibold text-foreground ${
          valueClass ?? ""
        }`}
      >
        {value}
      </span>
    </div>
  )
}

function ContactRow({
  icon,
  value,
  href,
}: {
  icon: React.ReactNode
  value: string
  href: string
}) {
  return (
    <a
      href={href}
      className="flex items-center gap-2.5 rounded-xl border border-border bg-input/25 px-3 py-2.5 text-sm text-foreground transition-colors hover:border-secondary/40 hover:bg-input/40"
    >
      <span className="shrink-0 text-secondary">{icon}</span>
      <span className="truncate">{value}</span>
    </a>
  )
}

function Row({
  label,
  value,
  mono,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={`truncate text-right font-medium text-foreground ${
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  )
}
