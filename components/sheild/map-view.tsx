// Interactive journey map.
//
// Renders with the Google Maps JS API when VITE_GOOGLE_MAPS_API_KEY is set,
// and falls back to Leaflet + Carto dark tiles otherwise. The fallback needs
// no key at all, so a missing key or a Maps billing failure degrades the map
// instead of breaking the journey screens.
//
// The backend's GOOGLE_MAPS_API_KEY is deliberately server-side only, so the
// browser key here must be a separate, HTTP-referrer-restricted key.

import { memo, useEffect, useId, useRef, useState } from "react"
import type * as LeafletNS from "leaflet"
import "leaflet/dist/leaflet.css"

import { decodePolyline, type LatLng } from "@/lib/polyline"
import type { LocationPoint, NearbyPlace } from "@/lib/types"

const GOOGLE_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as
  | string
  | undefined

export type NearbyKind = "police" | "hospital" | "petrol" | "metro"

export type MapMarker = {
  id: string
  lat: number
  lng: number
  kind: "start" | "destination" | "current" | NearbyKind
  label: string
  sub?: string
}

// One visual language for both engines.
export const MARKER_STYLE: Record<
  MapMarker["kind"],
  { color: string; glyph: string; ring: string }
> = {
  start: { color: "#A855F7", glyph: "●", ring: "rgba(168,85,247,0.35)" },
  destination: { color: "#EC4899", glyph: "▲", ring: "rgba(236,72,153,0.35)" },
  current: { color: "#38BDF8", glyph: "◉", ring: "rgba(56,189,248,0.4)" },
  police: { color: "#60A5FA", glyph: "P", ring: "rgba(96,165,250,0.3)" },
  hospital: { color: "#F87171", glyph: "H", ring: "rgba(248,113,113,0.3)" },
  petrol: { color: "#FBBF24", glyph: "F", ring: "rgba(251,191,36,0.3)" },
  metro: { color: "#34D399", glyph: "M", ring: "rgba(52,211,153,0.3)" },
}

export const NEARBY_LABEL: Record<NearbyKind, string> = {
  police: "Police",
  hospital: "Hospital",
  petrol: "Petrol pump",
  metro: "Metro station",
}

// Turns the journey's four nearby arrays into markers.
export function nearbyMarkers(
  groups: { kind: NearbyKind; places: NearbyPlace[] }[],
): MapMarker[] {
  return groups.flatMap(({ kind, places }) =>
    places
      .filter((p) => p.latitude != null && p.longitude != null)
      .map((p, i) => ({
        id: `${kind}-${i}-${p.name}`,
        lat: p.latitude as number,
        lng: p.longitude as number,
        kind,
        label: p.name,
        sub: p.address,
      })),
  )
}

export function pointMarker(
  point: LocationPoint | null | undefined,
  kind: "start" | "destination" | "current",
  label: string,
): MapMarker | null {
  if (!point || point.latitude == null || point.longitude == null) return null
  return {
    id: kind,
    lat: point.latitude,
    lng: point.longitude,
    kind,
    label,
    sub: point.address,
  }
}

// Imperative handle so navigation chrome (zoom, recenter) can drive the map
// without the parent re-rendering it.
export type MapControls = {
  zoomIn: () => void
  zoomOut: () => void
  recenter: () => void
  fitRoute: () => void
}

type MapViewProps = {
  markers: MapMarker[]
  // Encoded polyline of the active route.
  polyline?: string
  // Encoded polylines of non-selected alternatives, drawn faintly behind.
  alternatePolylines?: string[]
  emergency?: boolean
  className?: string
  // Navigation mode: keep the map centred on the live position instead of
  // fitting the whole route on every update.
  follow?: boolean
  // Populated with the imperative handle once the map exists.
  controlsRef?: { current: MapControls | null }
  // Fired when the user pans or zooms, so follow mode can yield to them.
  onUserInteract?: () => void
  // Hides Leaflet's own control so custom chrome can replace it.
  hideDefaultZoom?: boolean
}

// Memoised: redrawing markers and polylines is the most expensive thing on
// the journey screens, and the parents re-render on every poll tick. Callers
// pass memoised `markers` / `alternatePolylines` arrays so the shallow compare
// actually holds.
export const MapView = memo(function MapView(props: MapViewProps) {
  const engine = GOOGLE_KEY ? "google" : "leaflet"
  return engine === "google" ? (
    <GoogleMapView {...props} />
  ) : (
    <LeafletMapView {...props} />
  )
})

// Straight-line fallback when no encoded route exists yet (pre-start preview).
function fallbackPath(markers: MapMarker[]): LatLng[] {
  const start = markers.find((m) => m.kind === "start")
  const end = markers.find((m) => m.kind === "destination")
  if (!start || !end) return []
  return [
    { lat: start.lat, lng: start.lng },
    { lat: end.lat, lng: end.lng },
  ]
}

function routeColor(emergency: boolean) {
  return emergency ? "#F43F5E" : "#C084FC"
}

// ==========================================
// Leaflet (no API key required)
// ==========================================

function markerHtml(marker: MapMarker) {
  const style = MARKER_STYLE[marker.kind]
  const primary = marker.kind === "start" || marker.kind === "destination"
  const size = primary ? 34 : marker.kind === "current" ? 26 : 24

  return `
    <div style="
      position:relative;
      width:${size}px;height:${size}px;
      display:flex;align-items:center;justify-content:center;
      border-radius:9999px;
      background:${style.color};
      color:#0b1026;
      font-weight:700;
      font-size:${primary ? 14 : 11}px;
      font-family:ui-sans-serif,system-ui,sans-serif;
      box-shadow:0 0 0 4px ${style.ring}, 0 6px 16px -4px rgba(0,0,0,0.6);
      border:2px solid rgba(255,255,255,0.85);
    ">${style.glyph}</div>
  `
}

// Leaflet is ~150 kB and was pulled into the shared chunk that every journey
// screen loads, blocking first paint on a library the page cannot use until it
// has data anyway. Loading it on demand moves that cost off the critical path;
// the promise is cached, so two maps on one screen fetch it once.
let leafletModule: Promise<typeof LeafletNS> | null = null

function loadLeaflet(): Promise<typeof LeafletNS> {
  if (!leafletModule) {
    leafletModule = import("leaflet").then((m) => m.default ?? m)
  }
  return leafletModule
}

function LeafletMapView({
  markers,
  polyline,
  alternatePolylines = [],
  emergency = false,
  className,
  follow = false,
  controlsRef,
  onUserInteract,
  hideDefaultZoom = false,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<LeafletNS.Map | null>(null)
  const layerRef = useRef<LeafletNS.LayerGroup | null>(null)
  // The whole route is framed once per route; after that the view belongs to
  // the user (or to follow mode), so it is not re-fitted on every GPS tick.
  const fittedKeyRef = useRef<string>("")
  const followRef = useRef(follow)
  followRef.current = follow
  // Latest values the imperative handle needs, without re-creating the map.
  const markersRef = useRef<MapMarker[]>(markers)
  markersRef.current = markers
  const fitRef = useRef<(() => void) | null>(null)

  // Create the map once, after the library has loaded.
  const [leaflet, setLeaflet] = useState<typeof LeafletNS | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadLeaflet().then((module) => {
      if (!cancelled) setLeaflet(module)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const L = leaflet
    if (!L || !containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      zoomControl: !hideDefaultZoom,
      attributionControl: true,
      scrollWheelZoom: false,
    }).setView([20.5937, 78.9629], 5)

    // Any deliberate gesture hands control back to the user.
    map.on("dragstart", () => onUserInteract?.())
    map.on("zoomstart", (e: LeafletNS.LeafletEvent) => {
      // Ignore programmatic zooms triggered by our own controls.
      if ((e as unknown as { hard?: boolean }).hard !== true) onUserInteract?.()
    })

    // Carto dark tiles keep the map consistent with the SHEild palette and
    // need no API key.
    L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
      {
        maxZoom: 20,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      },
    ).addTo(map)

    mapRef.current = map
    layerRef.current = L.layerGroup().addTo(map)

    if (controlsRef) {
      controlsRef.current = {
        zoomIn: () => map.zoomIn(),
        zoomOut: () => map.zoomOut(),
        recenter: () => {
          const current = markersRef.current.find((m) => m.kind === "current")
          if (current) map.setView([current.lat, current.lng], Math.max(map.getZoom(), 16))
        },
        fitRoute: () => {
          fittedKeyRef.current = ""
          fitRef.current?.()
        },
      }
    }

    return () => {
      map.remove()
      mapRef.current = null
      layerRef.current = null
      if (controlsRef) controlsRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaflet])

  // Redraw markers and routes whenever the data changes.
  useEffect(() => {
    const L = leaflet
    const map = mapRef.current
    const layer = layerRef.current
    if (!L || !map || !layer) return

    layer.clearLayers()

    for (const encoded of alternatePolylines) {
      const path = decodePolyline(encoded)
      if (path.length < 2) continue
      L.polyline(
        path.map((p) => [p.lat, p.lng] as [number, number]),
        { color: "#64748B", weight: 4, opacity: 0.45, dashArray: "6 8" },
      ).addTo(layer)
    }

    const path = polyline ? decodePolyline(polyline) : fallbackPath(markers)
    const isFallback = !polyline

    if (path.length >= 2) {
      // Casing underneath makes the route readable over dark tiles.
      L.polyline(
        path.map((p) => [p.lat, p.lng] as [number, number]),
        { color: "#0b1026", weight: 10, opacity: 0.55 },
      ).addTo(layer)

      L.polyline(
        path.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: routeColor(emergency),
          weight: 5,
          opacity: 0.95,
          dashArray: isFallback ? "8 10" : undefined,
        },
      ).addTo(layer)
    }

    for (const marker of markers) {
      L.marker([marker.lat, marker.lng], {
        icon: L.divIcon({
          html: markerHtml(marker),
          className: "",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
        zIndexOffset:
          marker.kind === "current"
            ? 1000
            : marker.kind === "start" || marker.kind === "destination"
              ? 500
              : 0,
      })
        .addTo(layer)
        .bindPopup(
          `<strong>${escapeHtml(marker.label)}</strong>${
            marker.sub ? `<br/><span>${escapeHtml(marker.sub)}</span>` : ""
          }`,
        )
    }

    // Framing. Re-fitting on every GPS tick would fight both the user and
    // follow mode, so the whole route is framed only when the route itself
    // changes; afterwards the view is either followed or left alone.
    const focus: [number, number][] = [
      ...path.map((p) => [p.lat, p.lng] as [number, number]),
      ...markers
        .filter((m) => m.kind === "start" || m.kind === "destination")
        .map((m) => [m.lat, m.lng] as [number, number]),
    ]

    const fit = () => {
      if (focus.length === 1) {
        map.setView(focus[0], 15)
      } else if (focus.length > 1) {
        map.fitBounds(L.latLngBounds(focus), { padding: [48, 48], maxZoom: 16 })
      }
    }
    fitRef.current = fit

    // Identity of the thing being framed: route shape plus its endpoints.
    const fitKey = `${polyline ?? ""}|${focus.length}|${focus[0]?.join(",") ?? ""}`
    const current = markers.find((m) => m.kind === "current")

    if (followRef.current && current) {
      const zoom = Math.max(map.getZoom() ?? 0, 16)
      map.setView([current.lat, current.lng], zoom, { animate: true })
      fittedKeyRef.current = fitKey
    } else if (fittedKeyRef.current !== fitKey) {
      fit()
      fittedKeyRef.current = fitKey
    }

    // The container is often sized by a parent that settles after paint.
    setTimeout(() => map.invalidateSize(), 0)
  }, [leaflet, markers, polyline, alternatePolylines, emergency, follow])

  return (
    <div ref={containerRef} className={className} role="application" aria-label="Journey map">
      {!leaflet && (
        <div className="flex h-full w-full items-center justify-center bg-[#0b1026]">
          <span className="size-6 animate-spin rounded-full border-2 border-primary/30 border-t-secondary" />
          <span className="sr-only">Loading map</span>
        </div>
      )}
    </div>
  )
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

// ==========================================
// Google Maps (requires a browser key)
// ==========================================

let googleLoader: Promise<void> | null = null

function loadGoogleMaps(key: string): Promise<void> {
  if (googleLoader) return googleLoader
  if (typeof window !== "undefined" && (window as never as { google?: unknown }).google) {
    googleLoader = Promise.resolve()
    return googleLoader
  }

  googleLoader = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async`
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error("Google Maps failed to load"))
    document.head.appendChild(script)
  })

  return googleLoader
}

// Dark styling so the Google basemap matches the SHEild palette.
const GOOGLE_DARK_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#0f1533" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0b1026" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#94a3b8" }] },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#1e2650" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#cbd5e1" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#0a0f28" }],
  },
  {
    featureType: "poi",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "transit",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
]

/* eslint-disable @typescript-eslint/no-explicit-any */
function GoogleMapView({
  markers,
  polyline,
  alternatePolylines = [],
  emergency = false,
  className,
  follow = false,
  controlsRef,
  onUserInteract,
  hideDefaultZoom = false,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<any>(null)
  const overlaysRef = useRef<any[]>([])
  const fittedKeyRef = useRef<string>("")
  const followRef = useRef(follow)
  followRef.current = follow
  const markersRef = useRef<MapMarker[]>(markers)
  markersRef.current = markers
  const [failed, setFailed] = useState(false)
  const instanceId = useId()

  useEffect(() => {
    if (!GOOGLE_KEY) return
    let cancelled = false

    loadGoogleMaps(GOOGLE_KEY)
      .then(() => {
        if (cancelled || !containerRef.current || mapRef.current) return
        const g = (window as any).google
        const map = new g.maps.Map(containerRef.current, {
          center: { lat: 20.5937, lng: 78.9629 },
          zoom: 5,
          disableDefaultUI: true,
          zoomControl: !hideDefaultZoom,
          styles: GOOGLE_DARK_STYLE,
          backgroundColor: "#0b1026",
        })
        mapRef.current = map

        map.addListener("dragstart", () => onUserInteract?.())

        if (controlsRef) {
          controlsRef.current = {
            zoomIn: () => map.setZoom((map.getZoom() ?? 15) + 1),
            zoomOut: () => map.setZoom((map.getZoom() ?? 15) - 1),
            recenter: () => {
              const cur = markersRef.current.find((m) => m.kind === "current")
              if (cur) {
                map.setCenter({ lat: cur.lat, lng: cur.lng })
                map.setZoom(Math.max(map.getZoom() ?? 0, 16))
              }
            },
            fitRoute: () => {
              fittedKeyRef.current = ""
            },
          }
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
    }
  }, [instanceId])

  useEffect(() => {
    const map = mapRef.current
    const g = (window as any).google
    if (!map || !g) return

    for (const overlay of overlaysRef.current) overlay.setMap(null)
    overlaysRef.current = []

    for (const encoded of alternatePolylines) {
      const path = decodePolyline(encoded)
      if (path.length < 2) continue
      overlaysRef.current.push(
        new g.maps.Polyline({
          path,
          map,
          strokeColor: "#64748B",
          strokeOpacity: 0.45,
          strokeWeight: 4,
        }),
      )
    }

    const path = polyline ? decodePolyline(polyline) : fallbackPath(markers)

    if (path.length >= 2) {
      overlaysRef.current.push(
        new g.maps.Polyline({
          path,
          map,
          strokeColor: "#0b1026",
          strokeOpacity: 0.55,
          strokeWeight: 10,
        }),
        new g.maps.Polyline({
          path,
          map,
          strokeColor: routeColor(emergency),
          strokeOpacity: polyline ? 0.95 : 0.6,
          strokeWeight: 5,
        }),
      )
    }

    const info = new g.maps.InfoWindow()

    for (const marker of markers) {
      const style = MARKER_STYLE[marker.kind]
      const primary = marker.kind === "start" || marker.kind === "destination"
      const scale = primary ? 9 : marker.kind === "current" ? 8 : 6

      const pin = new g.maps.Marker({
        position: { lat: marker.lat, lng: marker.lng },
        map,
        title: marker.label,
        zIndex: marker.kind === "current" ? 1000 : primary ? 500 : 1,
        icon: {
          path: g.maps.SymbolPath.CIRCLE,
          scale,
          fillColor: style.color,
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      })

      pin.addListener("click", () => {
        info.setContent(
          `<div style="color:#0b1026"><strong>${escapeHtml(marker.label)}</strong>${
            marker.sub ? `<br/>${escapeHtml(marker.sub)}` : ""
          }</div>`,
        )
        info.open({ map, anchor: pin })
      })

      overlaysRef.current.push(pin)
    }

    const focus = [
      ...path,
      ...markers
        .filter((m) => m.kind === "start" || m.kind === "destination")
        .map((m) => ({ lat: m.lat, lng: m.lng })),
    ]

    // Same framing rule as the Leaflet engine: fit once per route, then follow
    // or leave the view to the user.
    const fitKey = `${polyline ?? ""}|${focus.length}`
    const current = markers.find((m) => m.kind === "current")

    if (followRef.current && current) {
      map.setCenter({ lat: current.lat, lng: current.lng })
      map.setZoom(Math.max(map.getZoom() ?? 0, 16))
      fittedKeyRef.current = fitKey
    } else if (fittedKeyRef.current !== fitKey) {
      if (focus.length === 1) {
        map.setCenter(focus[0])
        map.setZoom(15)
      } else if (focus.length > 1) {
        const bounds = new g.maps.LatLngBounds()
        for (const p of focus) bounds.extend(p)
        map.fitBounds(bounds, 48)
      }
      fittedKeyRef.current = fitKey
    }
  }, [markers, polyline, alternatePolylines, emergency, follow])

  // A key that is present but rejected still has to render a usable map.
  if (failed) {
    return (
      <LeafletMapView
        markers={markers}
        polyline={polyline}
        alternatePolylines={alternatePolylines}
        emergency={emergency}
        className={className}
      />
    )
  }

  return <div ref={containerRef} className={className} />
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ==========================================
// Legend
// ==========================================

export function MapLegend({ kinds }: { kinds: MapMarker["kind"][] }) {
  const LABEL: Record<MapMarker["kind"], string> = {
    start: "Start",
    destination: "Destination",
    current: "You",
    police: "Police",
    hospital: "Hospital",
    petrol: "Petrol",
    metro: "Metro",
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {kinds.map((kind) => (
        <span
          key={kind}
          className="inline-flex items-center gap-1.5 text-[0.7rem] text-muted-foreground"
        >
          <span
            className="size-2.5 rounded-full ring-2 ring-white/70"
            style={{ background: MARKER_STYLE[kind].color }}
          />
          {LABEL[kind]}
        </span>
      ))}
    </div>
  )
}
