// Community Safety Map (Module 5).
//
// Everything reported nearby, on one map, filterable by category. Lazy-loaded
// as a route, and Leaflet itself is already loaded on demand by MapView, so
// nothing here touches the initial bundle.
//
// Every marker states its verification status. A single unreviewed report and
// a corroborated one are visually distinct, because presenting them
// identically is how a community map stops being believed — and a woman
// deciding whether to walk down a street deserves to know which she is
// looking at.

import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react"
import {
  ChevronRight,
  Check,
  Clock,
  Layers,
  MapPin,
  MessageSquare,
  Plus,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react"

import { AppPage } from "@/components/sheild/app-page"
import {
  MapLegend,
  MapView,
  NEARBY_LABEL,
  type MapMarker,
  type NearbyKind,
} from "@/components/sheild/map-view"
import { CardSkeleton, EmptyState, ErrorState, PageLoader, Spinner } from "@/components/sheild/states"
import { api, toErrorMessage } from "@/lib/api"
import { distanceBetween, formatDistance, getCurrentLocation } from "@/lib/geo"
import { clusterPoints, type Cluster } from "@/lib/clustering"
import {
  INCIDENT_CATEGORY_LIST,
  INCIDENT_STATUS_INFO,
  VERIFICATION_INFO,
  incidentAge,
  incidentCategory,
} from "@/lib/incidents"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { cn } from "@/lib/utils"
import type {
  Incident,
  IncidentCategory,
  LocationPoint,
  NearbyPlace,
  TimelineSeverity,
} from "@/lib/types"

// ==========================================
// Time window
// ==========================================
//
// A three-month-old harassment report and one filed an hour ago say very
// different things about a street tonight. The backend already accepts `days`,
// so the window is a real query rather than a client-side trim of a fixed
// fetch — narrowing it genuinely asks for less.

type TimeWindow = { days: number; label: string; short: string }

const TIME_WINDOWS: TimeWindow[] = [
  { days: 1, label: "Last 24 hours", short: "24h" },
  { days: 7, label: "Last 7 days", short: "7d" },
  { days: 30, label: "Last 30 days", short: "30d" },
  { days: 90, label: "Last 90 days", short: "90d" },
]

const DEFAULT_WINDOW = TIME_WINDOWS[2]

// ==========================================
// Safe places
// ==========================================
//
// Police stations and hospitals are NOT a dataset SHEild queries for a map
// centre — there is no standalone Places endpoint on this backend, and adding
// one would spend Places quota on every pan.
//
// What SHEild genuinely holds is the set of police stations and hospitals
// already looked up and stored on the traveller's own journeys. Those are real
// coordinates from Google Places, so they are shown for what they are: help
// recorded on her recent journeys, not a live directory of the whole city.

type SafePlace = NearbyPlace & { kind: NearbyKind }

// The report form is only needed once someone chooses to file a report.
const IncidentReportForm = lazy(() =>
  import("@/components/sheild/incident-report-form").then((m) => ({
    default: m.IncidentReportForm,
  })),
)

// The media viewer is only needed once a report WITH media is opened.
const MediaViewer = lazy(() =>
  import("@/components/sheild/media-viewer").then((m) => ({ default: m.MediaViewer })),
)

const TONE_TEXT: Record<TimelineSeverity, string> = {
  info: "text-secondary",
  success: "text-emerald-300",
  warning: "text-amber-300",
  danger: "text-rose-300",
}

const TONE_BADGE: Record<TimelineSeverity, string> = {
  info: "border-secondary/40 bg-secondary/10 text-secondary",
  success: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  warning: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  danger: "border-rose-500/50 bg-rose-500/12 text-rose-300",
}

export default function CommunityMapPage() {
  const { user, ready } = useRequireAuth()

  const [centre, setCentre] = useState<LocationPoint | null>(null)
  const [active, setActive] = useState<Set<IncidentCategory>>(new Set())
  const [timeWindow, setTimeWindow] = useState<TimeWindow>(DEFAULT_WINDOW)
  const [showSafePlaces, setShowSafePlaces] = useState(true)
  const [selected, setSelected] = useState<Incident | null>(null)
  // A tapped marker opens a compact card over the map first. The full modal is
  // one more tap away, so glancing at what a pin is does not bury the map.
  const [peeked, setPeeked] = useState<Cluster<Incident> | null>(null)
  const [reporting, setReporting] = useState(false)
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState(false)

  // The map centre. A denied or unavailable GPS is not an error here — the
  // backend simply returns the most recent reports instead of the nearest, so
  // the map is still useful.
  //
  // Re-runs when the time window changes: `days` is a real backend parameter,
  // so narrowing the window asks for less data rather than hiding some of it.
  // Held in a ref as well as in state: the loader below needs the position
  // it already resolved, and reading it from state would make the position a
  // dependency of the loader, which would re-run the query every time the
  // position lands. Changing the time window must cost one incidents request,
  // not a fresh geolocation read and a reverse-geocode on top of it.
  const centreRef = useRef<LocationPoint | null>(null)

  const { data, loading, error, reload, setData } = useAsync(
    async () => {
      let point: LocationPoint | null = centreRef.current

      if (!point) {
        try {
          point = await getCurrentLocation()
          centreRef.current = point
          setCentre(point)
        } catch {
          // Fall through: an unlocated query returns recent reports rather
          // than nearby ones, which is still a useful map.
        }
      }

      return api.getIncidentMap({
        lat: point?.latitude,
        lng: point?.longitude,
        radius: 10000,
        days: timeWindow.days,
      })
    },
    { enabled: ready, deps: [timeWindow.days] },
  )

  // Police stations and hospitals recorded on this traveller's own journeys.
  // Loaded independently so a slow history never delays the map itself.
  const { data: history } = useAsync(
    () => (user ? api.getJourneyHistory(user.sheildId).catch(() => null) : Promise.resolve(null)),
    { enabled: ready && !!user },
  )

  const safePlaces = useMemo<SafePlace[]>(() => {
    const journeys = history?.journeys ?? []
    const seen = new Set<string>()
    const out: SafePlace[] = []

    // Most recent journeys first, capped: the same station appears on every
    // journey through a neighbourhood, and a map of two hundred duplicate pins
    // helps nobody.
    for (const journey of journeys.slice(0, 25)) {
      const groups: { kind: NearbyKind; places: NearbyPlace[] }[] = [
        { kind: "police", places: journey.nearbyPolice ?? [] },
        { kind: "hospital", places: journey.nearbyHospitals ?? [] },
      ]

      for (const { kind, places } of groups) {
        for (const place of places) {
          if (place.latitude == null || place.longitude == null) continue
          // Coordinates rather than name: the same station is returned with
          // slightly different display names across lookups.
          const key = `${kind}:${place.latitude.toFixed(4)},${place.longitude.toFixed(4)}`
          if (seen.has(key)) continue
          seen.add(key)
          out.push({ ...place, kind })
        }
      }
    }

    return out
  }, [history])

  const incidents = useMemo(() => data?.incidents ?? [], [data])

  const visible = useMemo(
    () => (active.size === 0 ? incidents : incidents.filter((i) => active.has(i.category))),
    [incidents, active],
  )

  // Reports that share a junction are collapsed into one counted marker.
  // Without this a dense area draws twenty overlapping pins, which hides how
  // many there are and makes every one of them unhittable.
  const clusters = useMemo(
    () =>
      clusterPoints(
        visible,
        (incident) => incident.location,
        (incident) => incident._id,
      ),
    [visible],
  )

  // Markers are memoised because MapView is memoised — a new array identity on
  // every render would redraw every marker on every keystroke.
  const markers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = clusters.map((cluster) => {
      // A cluster takes the colour of its most serious member, so a junction
      // with one harassment report among five road blocks does not read green.
      const worst =
        cluster.items.find((i) => incidentCategory(i.category).severity === "danger") ??
        cluster.items.find((i) => incidentCategory(i.category).severity === "warning") ??
        cluster.items[0]

      const category = incidentCategory(worst.category)

      return {
        id: cluster.id,
        lat: cluster.lat,
        lng: cluster.lng,
        kind: "incident" as const,
        color: category.color,
        glyph: "!",
        count: cluster.items.length,
        label:
          cluster.items.length > 1
            ? `${cluster.items.length} reports`
            : category.label,
        sub: worst.location.address || "",
        onClick: () => setPeeked(cluster),
      }
    })

    if (showSafePlaces) {
      for (const place of safePlaces) {
        list.push({
          id: `safe-${place.kind}-${place.latitude}-${place.longitude}`,
          lat: place.latitude as number,
          lng: place.longitude as number,
          kind: place.kind,
          label: place.name || NEARBY_LABEL[place.kind],
          sub: place.address,
        })
      }
    }

    if (centre) {
      list.push({
        id: "you",
        lat: centre.latitude,
        lng: centre.longitude,
        kind: "current",
        label: "You are here",
        sub: centre.address,
      })
    }

    return list
  }, [clusters, centre, safePlaces, showSafePlaces])

  // Only the kinds actually drawn, so the legend never explains a pin that
  // isn't on the map.
  const legendKinds = useMemo<MapMarker["kind"][]>(() => {
    const kinds: MapMarker["kind"][] = []
    if (clusters.length) kinds.push("incident")
    if (showSafePlaces) {
      if (safePlaces.some((p) => p.kind === "police")) kinds.push("police")
      if (safePlaces.some((p) => p.kind === "hospital")) kinds.push("hospital")
    }
    if (centre) kinds.push("current")
    return kinds
  }, [clusters.length, showSafePlaces, safePlaces, centre])

  const toggle = useCallback((category: IncidentCategory) => {
    setActive((prev) => {
      const next = new Set(prev)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      return next
    })
    // The open card belongs to the old filter set.
    setPeeked(null)
  }, [])

  // ==========================================
  // Voting
  // ==========================================

  const patch = useCallback(
    (updated: Incident) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              incidents: prev.incidents.map((i) => (i._id === updated._id ? updated : i)),
            }
          : prev,
      )
      setSelected((prev) => (prev && prev._id === updated._id ? updated : prev))
    },
    [setData],
  )

  async function vote(incident: Incident, kind: "confirm" | "dispute") {
    setBusy(true)
    setActionError("")
    try {
      const { incident: updated } = await api.voteIncident(incident._id, kind)
      patch(updated)
    } catch (err) {
      setActionError(toErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(incident: Incident) {
    setBusy(true)
    setActionError("")
    try {
      await api.deleteIncident(incident._id)
      setData((prev) =>
        prev
          ? {
              ...prev,
              total: Math.max(0, prev.total - 1),
              incidents: prev.incidents.filter((i) => i._id !== incident._id),
            }
          : prev,
      )
      setSelected(null)
    } catch (err) {
      setActionError(toErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title="Community Safety Map"
      subtitle="Incidents reported by people travelling near you."
      icon={<ShieldAlert className="size-6 text-secondary" />}
    >
      <div className="space-y-4">
        {/* ---- Time window + layers ---- */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Time window"
            className="inline-flex overflow-hidden rounded-full border border-border bg-input/25"
          >
            {TIME_WINDOWS.map((option) => (
              <button
                key={option.days}
                type="button"
                onClick={() => {
                  setTimeWindow(option)
                  setPeeked(null)
                }}
                aria-pressed={timeWindow.days === option.days}
                title={option.label}
                className={cn(
                  "px-3 py-1.5 text-xs font-medium transition-colors",
                  timeWindow.days === option.days
                    ? "bg-secondary/20 text-secondary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.short}
              </button>
            ))}
          </div>

          <span className="inline-flex items-center gap-1 text-[0.68rem] text-muted-foreground">
            <Clock className="size-3" />
            {timeWindow.label}
          </span>

          {safePlaces.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSafePlaces((on) => !on)}
              aria-pressed={showSafePlaces}
              className={cn(
                "ml-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                showSafePlaces
                  ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-300"
                  : "border-border bg-input/25 text-muted-foreground hover:text-foreground",
              )}
              title="Police stations and hospitals recorded on your own recent journeys. SHEild does not hold a live directory of the whole city."
            >
              <Layers className="size-3.5" />
              Help nearby
              <span className="rounded-full bg-white/10 px-1.5 text-[0.62rem] font-semibold">
                {safePlaces.length}
              </span>
            </button>
          )}
        </div>

        {/* ---- Filters ---- */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActive(new Set())}
            aria-pressed={active.size === 0}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              active.size === 0
                ? "border-secondary/60 bg-secondary/15 text-secondary"
                : "border-border bg-input/25 text-muted-foreground hover:text-foreground",
            )}
          >
            All
            <span className="rounded-full bg-white/10 px-1.5 text-[0.62rem] font-semibold">
              {incidents.length}
            </span>
          </button>

          {INCIDENT_CATEGORY_LIST.map((category) => {
            const count = data?.counts?.[category.value] ?? 0
            const on = active.has(category.value)
            return (
              <button
                key={category.value}
                type="button"
                onClick={() => toggle(category.value)}
                aria-pressed={on}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  on
                    ? "border-secondary/60 bg-secondary/15 text-secondary"
                    : "border-border bg-input/25 text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full ring-1 ring-white/30"
                  style={{ background: category.color }}
                />
                {category.label}
                {count > 0 && (
                  <span className="rounded-full bg-white/10 px-1.5 text-[0.62rem] font-semibold">
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {actionError && <ErrorState message={actionError} />}

        {/* ---- Map ---- */}
        {loading && !data ? (
          <CardSkeleton className="h-[26rem]" />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : (
          <>
            <div className="relative overflow-hidden rounded-2xl border border-border">
              <MapView markers={markers} className="h-[26rem] w-full" />

              {/* Marker info card. Sits over the map so a pin can be
                  identified without losing sight of where it is. */}
              {peeked && (
                <MarkerCard
                  cluster={peeked}
                  centre={centre}
                  onOpen={(incident) => {
                    setSelected(incident)
                    setPeeked(null)
                  }}
                  onClose={() => setPeeked(null)}
                />
              )}
            </div>

            <MapLegend kinds={legendKinds} />

            <p className="text-xs text-muted-foreground">
              Showing {visible.length} report{visible.length === 1 ? "" : "s"} in{" "}
              {clusters.length} location{clusters.length === 1 ? "" : "s"}
              {data ? ` from the last ${data.days} days` : ""}
              {centre ? ` within ${Math.round((data?.radiusMeters ?? 0) / 1000)} km` : ""}
              {!centre && " · location unavailable, showing the most recent reports"}
              {showSafePlaces && safePlaces.length > 0 && (
                <>
                  {" · "}
                  {safePlaces.length} police station
                  {safePlaces.length === 1 ? "" : "s"} and hospitals from your own
                  journeys
                </>
              )}
            </p>

            {/* ---- List ---- */}
            {visible.length === 0 ? (
              <EmptyState
                icon={<MapPin className="size-5 text-secondary" />}
                title="No reports here"
                desc="Nothing has been reported in this area recently. That's good news — and you can be the first to flag something if you spot it."
              />
            ) : (
              <ul className="space-y-2">
                {visible.map((incident) => (
                  <IncidentRow
                    key={incident._id}
                    incident={incident}
                    onOpen={() => setSelected(incident)}
                  />
                ))}
              </ul>
            )}
          </>
        )}

        {/* ---- Report button ---- */}
        <button
          type="button"
          onClick={() => setReporting(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
        >
          <Plus className="size-4" />
          Report an incident
        </button>
      </div>

      {/* ---- Detail panel ---- */}
      {selected && (
        <IncidentDetail
          incident={selected}
          busy={busy}
          onClose={() => setSelected(null)}
          onVote={(kind) => void vote(selected, kind)}
          onDelete={() => void remove(selected)}
          onUpdated={patch}
        />
      )}

      {/* ---- Report form ---- */}
      {reporting && (
        <Suspense
          fallback={
            // Same z-index as the form itself (see incident-report-form.tsx):
            // this placeholder must clear Leaflet's controls too, or the map
            // shows through for the moment before the form's chunk loads.
            <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/70 backdrop-blur-sm">
              <Spinner className="size-6" />
            </div>
          }
        >
          <IncidentReportForm
            initialLocation={centre}
            onClose={() => setReporting(false)}
            onReported={() => void reload()}
          />
        </Suspense>
      )}
    </AppPage>
  )
}

// ==========================================
// Marker info card
// ==========================================
//
// What a tapped pin actually is, shown over the map rather than in a modal.
// Full-screen detail buries the one thing the reader is using to make sense of
// the report — where it is in relation to everything else. The full record is
// still one tap away.
//
// A clustered pin lists its members: a junction with five reports is a
// different fact from a junction with one, and collapsing them into "the most
// recent" would throw that away.

function MarkerCard({
  cluster,
  centre,
  onOpen,
  onClose,
}: {
  cluster: Cluster<Incident>
  centre: LocationPoint | null
  onOpen: (incident: Incident) => void
  onClose: () => void
}) {
  const multiple = cluster.items.length > 1

  const away = centre
    ? distanceBetween(centre, { latitude: cluster.lat, longitude: cluster.lng })
    : null

  return (
    <div
      role="dialog"
      aria-label={multiple ? `${cluster.items.length} reports at this location` : "Report"}
      // Above Leaflet's own panes (z-400) without reaching the app's modals.
      className="absolute inset-x-3 bottom-3 z-[520] overflow-hidden rounded-2xl border border-border bg-[#0d1230]/97 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95)] backdrop-blur-2xl"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5">
        <p className="min-w-0 truncate text-xs font-semibold tracking-tight text-foreground">
          {multiple ? `${cluster.items.length} reports here` : "Report"}
          {away != null && (
            <span className="ml-2 font-normal text-muted-foreground">
              {formatDistance(away)} away
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </header>

      <ul className="max-h-44 overflow-y-auto overscroll-contain">
        {cluster.items.map((incident) => {
          const category = incidentCategory(incident.category)
          const verification = VERIFICATION_INFO[incident.verificationScore]

          return (
            <li key={incident._id}>
              <button
                type="button"
                onClick={() => onOpen(incident)}
                className="flex w-full items-start gap-2.5 border-b border-border/40 px-4 py-2.5 text-left transition-colors last:border-b-0 hover:bg-white/[0.04]"
              >
                <span
                  aria-hidden="true"
                  className="mt-1 size-2.5 shrink-0 rounded-full ring-2 ring-white/20"
                  style={{ background: category.color }}
                />

                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {category.label}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-1.5 py-px text-[0.58rem] font-medium",
                        TONE_BADGE[verification.tone],
                      )}
                    >
                      {verification.label}
                    </span>
                  </span>

                  {incident.description && (
                    <span className="mt-0.5 line-clamp-1 block text-[0.68rem] text-muted-foreground">
                      {incident.description}
                    </span>
                  )}

                  <span className="mt-0.5 block text-[0.62rem] text-muted-foreground">
                    {incidentAge(incident.occurredAt)}
                    {incident.location.address && ` · ${incident.location.address}`}
                  </span>
                </span>

                <ChevronRight className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ==========================================
// Row
// ==========================================

function IncidentRow({
  incident,
  onOpen,
}: {
  incident: Incident
  onOpen: () => void
}) {
  const category = incidentCategory(incident.category)
  const status = INCIDENT_STATUS_INFO[incident.status]

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-3 rounded-2xl border border-border bg-input/20 p-3.5 text-left transition-colors hover:bg-input/35"
      >
        <span
          aria-hidden="true"
          className="mt-1 size-2.5 shrink-0 rounded-full ring-2 ring-white/20"
          style={{ background: category.color }}
        />

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium tracking-tight text-foreground">
              {category.label}
            </span>
            <span
              className={cn(
                "rounded-full border px-1.5 py-0.5 text-[0.6rem] font-medium",
                TONE_BADGE[status.tone],
              )}
            >
              {status.label}
            </span>
            {incident.isOwn && (
              <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[0.6rem] font-medium text-muted-foreground">
                Yours
              </span>
            )}
          </span>

          {incident.description && (
            <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">
              {incident.description}
            </span>
          )}

          <span className="mt-1 block text-[0.68rem] text-muted-foreground">
            {incidentAge(incident.occurredAt)}
            {incident.location.address && ` · ${incident.location.address}`}
          </span>
        </span>
      </button>
    </li>
  )
}

// ==========================================
// Detail
// ==========================================

function IncidentDetail({
  incident,
  busy,
  onClose,
  onVote,
  onDelete,
  onUpdated,
}: {
  incident: Incident
  busy: boolean
  onClose: () => void
  onVote: (kind: "confirm" | "dispute") => void
  onDelete: () => void
  onUpdated: (incident: Incident) => void
}) {
  const category = incidentCategory(incident.category)
  const status = INCIDENT_STATUS_INFO[incident.status]

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${category.label} report`}
      // z-[1200]: Leaflet's own controls (.leaflet-top/.leaflet-bottom) sit at
      // z-index 1000, the highest value Leaflet's stylesheet ever sets — this
      // has to clear that, not just the rest of the app's modal band.
      className="fixed inset-0 z-[1200] flex items-end justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center"
    >
      <div className="my-auto w-full max-w-md animate-pop-in rounded-2xl border border-border bg-[#0d1230]/98 p-5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95)]">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-full ring-2 ring-white/20"
                style={{ background: category.color }}
              />
              {category.label}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {incidentAge(incident.occurredAt)} ·{" "}
              {new Date(incident.occurredAt).toLocaleString()}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>

        {/* Verification score (Module 4). This is the label that answers
            "should I trust this?", combining the moderator decision with the
            community vote — see Server/constants/incident.js for the order of
            authority. The raw community status is shown beside it so the two
            signals stay distinguishable rather than being collapsed into one. */}
        {(() => {
          const verification = VERIFICATION_INFO[incident.verificationScore]
          return (
            <div
              className={cn(
                "mt-4 rounded-xl border px-3.5 py-2.5",
                TONE_BADGE[verification.tone],
              )}
            >
              <p className="flex items-center justify-between gap-2 text-xs font-semibold">
                {verification.label}
                <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[0.6rem] font-medium capitalize opacity-80">
                  {status.label}
                </span>
              </p>
              <p className="mt-0.5 text-[0.68rem] leading-relaxed opacity-80">
                {verification.hint}
              </p>
            </div>
          )
        })()}

        {incident.description && (
          <p className="mt-4 text-sm leading-relaxed text-foreground">
            {incident.description}
          </p>
        )}

        {incident.location.address && (
          <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5" />
            {incident.location.address}
          </p>
        )}

        {/* Uploaded media (Module 2). */}
        {incident.media.length > 0 && (
          <Suspense
            fallback={
              <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                <Spinner className="size-3.5" />
                Loading media…
              </div>
            }
          >
            <MediaViewer media={incident.media} className="mt-4" />
          </Suspense>
        )}

        {/* Legacy URL-only attachments, from reports filed before uploads
            existed. Retained so nothing that already worked stops working. */}
        {incident.attachments.length > 0 && (
          <div className="mt-4 space-y-2">
            {incident.attachments.map((attachment) =>
              attachment.kind === "image" ? (
                <img
                  key={attachment.url}
                  src={attachment.url}
                  alt="Incident attachment"
                  className="max-h-56 w-full rounded-xl object-cover"
                  loading="lazy"
                />
              ) : (
                <audio
                  key={attachment.url}
                  src={attachment.url}
                  controls
                  className="w-full"
                />
              ),
            )}
          </div>
        )}

        <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <ThumbsUp className="size-3.5 text-emerald-300" />
            {incident.confirmations} confirmed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ThumbsDown className="size-3.5 text-amber-300" />
            {incident.disputes} disputed
          </span>
          {incident.anonymous && (
            <span className={cn("ml-auto", TONE_TEXT.info)}>Anonymous</span>
          )}
        </div>

        {/* Voting is hidden on your own report — the backend rejects it, and
            offering a button that always errors is worse than not offering it. */}
        {!incident.isOwn ? (
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => onVote("confirm")}
              disabled={busy || incident.viewerConfirmed}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-2.5 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-400/20 disabled:opacity-45"
            >
              {incident.viewerConfirmed ? (
                <>
                  <Check className="size-3.5" />
                  You confirmed
                </>
              ) : (
                <>
                  <ThumbsUp className="size-3.5" />
                  This is accurate
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onVote("dispute")}
              disabled={busy || incident.viewerDisputed}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-400/20 disabled:opacity-45"
            >
              {incident.viewerDisputed ? (
                <>
                  <Check className="size-3.5" />
                  You disputed
                </>
              ) : (
                <>
                  <ThumbsDown className="size-3.5" />
                  Not accurate
                </>
              )}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
          >
            <Trash2 className="size-3.5" />
            Delete my report
          </button>
        )}

        {/* Comments (Module 4). Context a vote cannot carry — "the lights are
            back on", "this was two streets further north". */}
        <CommentThread incident={incident} onUpdated={onUpdated} />
      </div>
    </div>
  )
}

// ==========================================
// Comment thread
// ==========================================

function CommentThread({
  incident,
  onUpdated,
}: {
  incident: Incident
  onUpdated: (incident: Incident) => void
}) {
  const [body, setBody] = useState("")
  const [anonymous, setAnonymous] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState("")

  async function post(event: React.FormEvent) {
    event.preventDefault()

    const text = body.trim()
    if (!text) return

    setPosting(true)
    setError("")

    try {
      const { incident: updated } = await api.addIncidentComment(incident._id, {
        body: text,
        anonymous,
      })
      onUpdated(updated)
      setBody("")
    } catch (err) {
      setError(toErrorMessage(err))
    } finally {
      setPosting(false)
    }
  }

  async function remove(commentId: string) {
    try {
      const { incident: updated } = await api.deleteIncidentComment(
        incident._id,
        commentId,
      )
      onUpdated(updated)
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <section className="mt-5 border-t border-border/60 pt-4">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <MessageSquare className="size-3.5" />
        {incident.commentCount > 0
          ? `${incident.commentCount} comment${incident.commentCount === 1 ? "" : "s"}`
          : "Comments"}
      </h3>

      {incident.comments.length > 0 && (
        <ul className="mt-3 space-y-2">
          {incident.comments.map((comment) => (
            <li
              key={comment._id}
              className="rounded-xl border border-border bg-input/20 p-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[0.68rem] font-medium text-foreground">
                  {comment.anonymous
                    ? "Anonymous"
                    : comment.authorName || "A traveller"}
                  {comment.isOwn && (
                    <span className="ml-1.5 text-muted-foreground">(you)</span>
                  )}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  <time className="text-[0.6rem] text-muted-foreground">
                    {incidentAge(comment.createdAt)}
                  </time>
                  {comment.isOwn && (
                    <button
                      type="button"
                      onClick={() => void remove(comment._id)}
                      aria-label="Delete comment"
                      className="rounded p-0.5 text-muted-foreground transition-colors hover:text-rose-300"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {comment.body}
              </p>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={post} className="mt-3">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, 500))}
          rows={2}
          placeholder="Add context — is this still happening?"
          className="w-full resize-none rounded-xl border border-input bg-white/[0.03] px-3 py-2 text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/60"
        />

        {error && <p className="mt-1.5 text-[0.65rem] text-rose-300">{error}</p>}

        <div className="mt-2 flex items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[0.65rem] text-muted-foreground">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
              className="size-3 accent-[#A855F7]"
            />
            Post anonymously
          </label>

          <button
            type="submit"
            disabled={!body.trim() || posting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-secondary/40 bg-secondary/10 px-3 py-1.5 text-[0.68rem] font-medium text-secondary transition-colors hover:bg-secondary/20 disabled:opacity-40"
          >
            {posting && <Spinner className="size-3" />}
            Post
          </button>
        </div>
      </form>
    </section>
  )
}
