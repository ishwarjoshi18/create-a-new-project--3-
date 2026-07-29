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
  kind: "start" | "destination" | "current" | NearbyKind | "incident"
  label: string
  sub?: string
  // Overrides the kind's default colour. Used by the community safety map,
  // where every incident category has its own colour — declaring eight more
  // marker kinds would duplicate the category table that already exists in
  // constants/incident.js. Existing callers pass neither and are unaffected.
  color?: string
  // Overrides the glyph rendered inside the pin (Leaflet engine).
  glyph?: string
  // How many reports this one marker stands for. Above 1 it is drawn as a
  // counted cluster — larger, with the number inside — instead of a pin.
  // Callers that pass nothing get the previous single-marker rendering.
  count?: number
  // Fired when the marker is clicked, so the map can drive a detail panel.
  onClick?: () => void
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
  incident: { color: "#F43F5E", glyph: "!", ring: "rgba(244,63,94,0.35)" },
}

// Resolves a marker's final appearance, applying any per-marker override.
function markerStyle(marker: MapMarker) {
  const base = MARKER_STYLE[marker.kind] ?? MARKER_STYLE.incident
  if (!marker.color && !marker.glyph) return base

  return {
    color: marker.color ?? base.color,
    glyph: marker.glyph ?? base.glyph,
    // Derived from the override so the halo matches the pin. Hex with an
    // alpha suffix is understood by every engine used here.
    ring: marker.color ? `${marker.color}59` : base.ring,
  }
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

// One route drawn on the map in its own colour.
//
// Additive: when `routeLayers` is supplied it replaces `polyline` /
// `alternatePolylines` for that map. Every existing caller passes neither and
// is completely unaffected.
export type RouteLayer = {
  id: string
  polyline: string
  color: string
  selected: boolean
  label?: string
}

type MapViewProps = {
  markers: MapMarker[]
  // Encoded polyline of the active route.
  polyline?: string
  // Encoded polylines of non-selected alternatives, drawn faintly behind.
  alternatePolylines?: string[]
  // Several routes at once, each in its own colour, with the selected one
  // drawn thicker and on top. Takes precedence over `polyline` when present.
  routeLayers?: RouteLayer[]
  // Fired when a route line is clicked, so the map can drive selection the way
  // a map app does.
  onSelectRoute?: (id: string) => void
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
  // Device course in degrees clockwise from north. Rotates the cone on the
  // "you are here" marker so it points the way the traveller is facing.
  // Null on a device that reports no course; the cone is then hidden rather
  // than left pointing north, which would be a lie.
  heading?: number | null
}

// ==========================================
// Live position marker
// ==========================================
//
// The current-position marker is managed apart from every other marker, and
// this is the difference between a map that shows where you were and one that
// feels like navigation.
//
// The rest of the markers are static for the life of a journey, so they are
// cleared and redrawn whenever the data changes. Doing that to the live
// position instead makes it teleport: a GPS fix lands every second or two and
// the dot jumps between them. Here it is created once and then eased between
// fixes on requestAnimationFrame, so movement reads as movement.

// How long the marker takes to travel between two fixes. Slightly longer than
// a typical fix interval, so the dot is still gliding when the next one lands
// rather than arriving and waiting.
const MARKER_EASE_MS = 900

// A jump larger than this is a repositioning, not travel — a first fix, a
// tunnel exit, a route change. Animating across it would send the dot sailing
// over half the city, so it is applied instantly.
const MARKER_TELEPORT_METERS = 400

const easeOut = (t: number) => 1 - (1 - t) * (1 - t)

function metersApart(a: LatLng, b: LatLng): number {
  // Equirectangular approximation. Only ever compared against a threshold, so
  // the sub-metre error a full haversine would remove does not matter, and
  // this runs on every animation frame.
  const dLat = (b.lat - a.lat) * 111320
  const dLng = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180)
  return Math.hypot(dLat, dLng)
}

/**
 * Eases a marker from `from` to `to`, calling `apply` on each frame.
 * Returns a cancel function; calling it stops the animation where it stands.
 */
function easeMarker(
  from: LatLng,
  to: LatLng,
  apply: (point: LatLng) => void,
): () => void {
  // Instant for a teleport, and for anyone who has asked for less motion.
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

  if (reduced || metersApart(from, to) > MARKER_TELEPORT_METERS) {
    apply(to)
    return () => {}
  }

  let frame = 0
  const start = performance.now()

  const step = (at: number) => {
    const progress = Math.min(1, (at - start) / MARKER_EASE_MS)
    const eased = easeOut(progress)

    apply({
      lat: from.lat + (to.lat - from.lat) * eased,
      lng: from.lng + (to.lng - from.lng) * eased,
    })

    if (progress < 1) frame = requestAnimationFrame(step)
  }

  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}

// The live-position pin: a dot with a heading cone above it. The cone lives in
// its own element so the bearing can be updated with a CSS transform, without
// rebuilding the icon — rebuilding it on every heading change would restart the
// position animation and undo the smoothing above.
function currentMarkerHtml(): string {
  const style = MARKER_STYLE.current

  return `
    <div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;">
      <span data-bearing style="
        position:absolute;
        inset:0;
        display:flex;
        align-items:flex-start;
        justify-content:center;
        opacity:0;
        transition:transform 400ms cubic-bezier(0.22,1,0.36,1), opacity 250ms ease-out;
      ">
        <svg width="15" height="13" viewBox="0 0 15 13" aria-hidden="true">
          <path d="M7.5 0 L14 12 L7.5 8.8 L1 12 Z"
                fill="${style.color}"
                stroke="rgba(255,255,255,0.92)"
                stroke-width="1.2"
                stroke-linejoin="round" />
        </svg>
      </span>
      <span style="
        width:18px;height:18px;border-radius:9999px;
        background:${style.color};
        border:3px solid rgba(255,255,255,0.92);
        box-shadow:0 0 0 6px ${style.ring}, 0 6px 16px -4px rgba(0,0,0,0.6);
      "></span>
    </div>
  `
}

/** Points the heading cone, or hides it when the device reports no course. */
function applyBearing(root: Element | null | undefined, heading: number | null) {
  const cone = root?.querySelector?.("[data-bearing]")
  if (!(cone instanceof globalThis.HTMLElement)) return

  if (heading == null || Number.isNaN(heading)) {
    cone.style.opacity = "0"
    return
  }

  cone.style.opacity = "1"
  cone.style.transform = `rotate(${heading}deg)`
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

// A clustered marker grows with what it contains, so a junction with twenty
// reports reads as heavier than one with two before the number is even read.
function clusterSize(count: number) {
  if (count >= 25) return 46
  if (count >= 10) return 40
  if (count >= 5) return 36
  return 32
}

function markerHtml(marker: MapMarker) {
  const style = markerStyle(marker)
  const count = marker.count ?? 1

  if (count > 1) {
    const size = clusterSize(count)

    return `
      <div style="
        position:relative;
        width:${size}px;height:${size}px;
        display:flex;align-items:center;justify-content:center;
        border-radius:9999px;
        background:${style.color};
        color:#0b1026;
        font-weight:700;
        font-size:${size >= 40 ? 13 : 11}px;
        font-family:ui-sans-serif,system-ui,sans-serif;
        box-shadow:0 0 0 5px ${style.ring}, 0 6px 18px -4px rgba(0,0,0,0.7);
        border:2px solid rgba(255,255,255,0.9);
      ">${count > 99 ? "99+" : count}</div>
    `
  }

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
  routeLayers,
  onSelectRoute,
  emergency = false,
  className,
  follow = false,
  controlsRef,
  onUserInteract,
  hideDefaultZoom = false,
  heading = null,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<LeafletNS.Map | null>(null)
  const layerRef = useRef<LeafletNS.LayerGroup | null>(null)
  // The live-position marker is held outside the redrawn layer so it can be
  // eased between fixes instead of being destroyed and recreated on each one.
  const currentPinRef = useRef<LeafletNS.Marker | null>(null)
  const currentAtRef = useRef<LatLng | null>(null)
  const cancelEaseRef = useRef<(() => void) | null>(null)
  // The whole route is framed once per route; after that the view belongs to
  // the user (or to follow mode), so it is not re-fitted on every GPS tick.
  const fittedKeyRef = useRef<string>("")
  const followRef = useRef(follow)
  followRef.current = follow
  // Latest values the imperative handle needs, without re-creating the map.
  const markersRef = useRef<MapMarker[]>(markers)
  markersRef.current = markers
  const fitRef = useRef<(() => void) | null>(null)
  const selectRef = useRef(onSelectRoute)
  selectRef.current = onSelectRoute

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
      cancelEaseRef.current?.()
      cancelEaseRef.current = null
      map.remove()
      mapRef.current = null
      layerRef.current = null
      currentPinRef.current = null
      currentAtRef.current = null
      if (controlsRef) controlsRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaflet])

  // ---- Live position -----------------------------------------------------
  //
  // Its own effect, and its own marker instance. Everything else on the map is
  // static for the life of a journey; this is the one thing that moves, and it
  // is the only thing that has to move smoothly.

  useEffect(() => {
    const L = leaflet
    const map = mapRef.current
    if (!L || !map) return

    const current = markers.find((marker) => marker.kind === "current")

    if (!current) {
      cancelEaseRef.current?.()
      cancelEaseRef.current = null
      currentPinRef.current?.remove()
      currentPinRef.current = null
      currentAtRef.current = null
      return
    }

    const target = { lat: current.lat, lng: current.lng }

    if (!currentPinRef.current) {
      currentPinRef.current = L.marker([target.lat, target.lng], {
        icon: L.divIcon({
          html: currentMarkerHtml(),
          className: "",
          iconSize: [40, 40],
          iconAnchor: [20, 20],
        }),
        // Above every other pin and every route line: it is the one marker
        // that must never be hidden underneath something else.
        zIndexOffset: 1200,
        keyboard: false,
        interactive: false,
      }).addTo(map)

      currentAtRef.current = target
    } else {
      const from = currentAtRef.current ?? target
      const pin = currentPinRef.current

      cancelEaseRef.current?.()
      cancelEaseRef.current = easeMarker(from, target, (point) => {
        pin.setLatLng([point.lat, point.lng])
      })

      currentAtRef.current = target
    }

    applyBearing(currentPinRef.current.getElement(), heading)
  }, [leaflet, markers, heading])

  // Redraw markers and routes whenever the data changes.
  useEffect(() => {
    const L = leaflet
    const map = mapRef.current
    const layer = layerRef.current
    if (!L || !map || !layer) return

    layer.clearLayers()

    // Multi-route mode: every route in its own colour, unselected ones first
    // so the selected line always sits on top rather than being crossed out by
    // whichever route happens to be drawn last.
    const layers = routeLayers ?? []
    const multi = layers.length > 0

    if (multi) {
      const ordered = [
        ...layers.filter((r) => !r.selected),
        ...layers.filter((r) => r.selected),
      ]

      for (const entry of ordered) {
        const routePath = decodePolyline(entry.polyline)
        if (routePath.length < 2) continue

        const latLngs = routePath.map((p) => [p.lat, p.lng] as [number, number])

        // Dark casing keeps every colour readable over dark tiles.
        L.polyline(latLngs, {
          color: "#0b1026",
          weight: entry.selected ? 12 : 8,
          opacity: entry.selected ? 0.7 : 0.4,
          interactive: false,
        }).addTo(layer)

        const line = L.polyline(latLngs, {
          color: entry.color,
          weight: entry.selected ? 7 : 4,
          opacity: entry.selected ? 1 : 0.55,
          // A selected route reads as one continuous line; the rest are dashed
          // so they stay legible where two routes share a road.
          dashArray: entry.selected ? undefined : "7 9",
          // Wide invisible hit area — a 4px line is unhittable on a phone.
          bubblingMouseEvents: false,
        }).addTo(layer)

        const element = (line as unknown as { getElement?: () => Element | null })
          .getElement?.()

        if (selectRef.current) {
          line.on("click", () => selectRef.current?.(entry.id))
          // The rendered path is an SVG element, so the cursor can say it is
          // clickable.
          if (element instanceof globalThis.SVGElement) {
            element.style.cursor = "pointer"
          }
        }

        // Draw the selected route on. getTotalLength() gives the exact path
        // length, so the dash animation covers the whole line rather than a
        // guessed constant.
        if (entry.selected && element instanceof globalThis.SVGPathElement) {
          const length = Math.ceil(element.getTotalLength())
          element.style.setProperty("--route-length", String(length))
          element.classList.add("route-draw")
        }

        if (entry.label) line.bindTooltip(entry.label, { sticky: true })
      }
    }

    for (const encoded of multi ? [] : alternatePolylines) {
      const path = decodePolyline(encoded)
      if (path.length < 2) continue
      L.polyline(
        path.map((p) => [p.lat, p.lng] as [number, number]),
        { color: "#64748B", weight: 4, opacity: 0.45, dashArray: "6 8" },
      ).addTo(layer)
    }

    const path = multi
      ? decodePolyline(layers.find((r) => r.selected)?.polyline ?? layers[0].polyline)
      : polyline
        ? decodePolyline(polyline)
        : fallbackPath(markers)
    const isFallback = !multi && !polyline

    if (!multi && path.length >= 2) {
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

    // The live position is deliberately absent from this loop: it is owned by
    // the effect above, which eases it between fixes. Clearing and recreating
    // it here would make it teleport on every redraw.
    for (const marker of markers) {
      if (marker.kind === "current") continue

      const pin = L.marker([marker.lat, marker.lng], {
        icon: L.divIcon({
          html: markerHtml(marker),
          className: "",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
        zIndexOffset:
          marker.kind === "start" || marker.kind === "destination" ? 500 : 0,
      }).addTo(layer)

      // A marker with its own click handler drives a detail panel instead of a
      // popup — the community map shows a full incident card, which does not
      // fit in a Leaflet tooltip.
      if (marker.onClick) {
        pin.on("click", marker.onClick)
      } else {
        pin.bindPopup(
          `<strong>${escapeHtml(marker.label)}</strong>${
            marker.sub ? `<br/><span>${escapeHtml(marker.sub)}</span>` : ""
          }`,
        )
      }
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
    const fitKey = multi
      ? `multi|${layers.map((r) => r.id).join("-")}|${focus.length}`
      : `${polyline ?? ""}|${focus.length}|${focus[0]?.join(",") ?? ""}`
    const current = markers.find((m) => m.kind === "current")

    if (followRef.current && current) {
      // Panning is smooth; changing zoom is not, so the zoom is only forced
      // the first time follow mode takes hold. After that the camera glides
      // alongside the marker instead of snapping to it on every fix.
      const zoom = map.getZoom() ?? 0
      if (zoom < 16) {
        map.setView([current.lat, current.lng], 16, { animate: true })
      } else {
        map.panTo([current.lat, current.lng], {
          animate: true,
          duration: 0.9,
          easeLinearity: 0.3,
        })
      }
      fittedKeyRef.current = fitKey
    } else if (fittedKeyRef.current !== fitKey) {
      fit()
      fittedKeyRef.current = fitKey
    }

    // The container is often sized by a parent that settles after paint.
    const resize = setTimeout(() => map.invalidateSize(), 0)
    return () => clearTimeout(resize)
  }, [leaflet, markers, polyline, alternatePolylines, routeLayers, emergency, follow])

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
  routeLayers,
  onSelectRoute,
  emergency = false,
  className,
  follow = false,
  controlsRef,
  onUserInteract,
  hideDefaultZoom = false,
  heading = null,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<any>(null)
  const overlaysRef = useRef<any[]>([])
  // Same split as the Leaflet engine: the live position is its own marker,
  // eased between fixes rather than destroyed and rebuilt with the overlays.
  const currentPinRef = useRef<any>(null)
  const currentAtRef = useRef<LatLng | null>(null)
  const cancelEaseRef = useRef<(() => void) | null>(null)
  const fittedKeyRef = useRef<string>("")
  const followRef = useRef(follow)
  followRef.current = follow
  const markersRef = useRef<MapMarker[]>(markers)
  markersRef.current = markers
  const selectRef = useRef(onSelectRoute)
  selectRef.current = onSelectRoute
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
      cancelEaseRef.current?.()
      cancelEaseRef.current = null
      currentPinRef.current?.setMap(null)
      currentPinRef.current = null
      currentAtRef.current = null
    }
  }, [instanceId])

  // ---- Live position -----------------------------------------------------

  useEffect(() => {
    const map = mapRef.current
    const g = (window as any).google
    if (!map || !g) return

    const current = markers.find((marker) => marker.kind === "current")

    if (!current) {
      cancelEaseRef.current?.()
      cancelEaseRef.current = null
      currentPinRef.current?.setMap(null)
      currentPinRef.current = null
      currentAtRef.current = null
      return
    }

    const target = { lat: current.lat, lng: current.lng }
    const known = heading != null && !Number.isNaN(heading)

    // Google's own arrow symbol takes a rotation, so the bearing is drawn by
    // the map rather than by CSS. Without a course it falls back to a plain
    // circle — an arrow pointing north on a device that reports no heading
    // would be a fabrication.
    const icon = known
      ? {
          path: g.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 5.5,
          rotation: heading as number,
          fillColor: MARKER_STYLE.current.color,
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        }
      : {
          path: g.maps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: MARKER_STYLE.current.color,
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        }

    if (!currentPinRef.current) {
      currentPinRef.current = new g.maps.Marker({
        position: target,
        map,
        title: current.label,
        zIndex: 1200,
        clickable: false,
        icon,
      })
      currentAtRef.current = target
      return
    }

    currentPinRef.current.setIcon(icon)

    const from = currentAtRef.current ?? target
    const pin = currentPinRef.current

    cancelEaseRef.current?.()
    cancelEaseRef.current = easeMarker(from, target, (point) => {
      pin.setPosition(point)
    })

    currentAtRef.current = target
  }, [markers, heading])

  useEffect(() => {
    const map = mapRef.current
    const g = (window as any).google
    if (!map || !g) return

    for (const overlay of overlaysRef.current) overlay.setMap(null)
    overlaysRef.current = []

    // Multi-route mode: unselected first, so the selected line lands on top.
    const layers = routeLayers ?? []
    const multi = layers.length > 0

    if (multi) {
      const ordered = [
        ...layers.filter((r) => !r.selected),
        ...layers.filter((r) => r.selected),
      ]

      for (const entry of ordered) {
        const routePath = decodePolyline(entry.polyline)
        if (routePath.length < 2) continue

        overlaysRef.current.push(
          new g.maps.Polyline({
            path: routePath,
            map,
            strokeColor: "#0b1026",
            strokeOpacity: entry.selected ? 0.7 : 0.4,
            strokeWeight: entry.selected ? 12 : 8,
            clickable: false,
            zIndex: entry.selected ? 8 : 2,
          }),
        )

        const line = new g.maps.Polyline({
          path: routePath,
          map,
          strokeColor: entry.color,
          strokeOpacity: entry.selected ? 1 : 0.55,
          strokeWeight: entry.selected ? 7 : 4,
          clickable: !!selectRef.current,
          zIndex: entry.selected ? 9 : 3,
        })

        if (selectRef.current) {
          line.addListener("click", () => selectRef.current?.(entry.id))
        }

        overlaysRef.current.push(line)
      }
    }

    for (const encoded of multi ? [] : alternatePolylines) {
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

    const path = multi
      ? decodePolyline(layers.find((r) => r.selected)?.polyline ?? layers[0].polyline)
      : polyline
        ? decodePolyline(polyline)
        : fallbackPath(markers)

    if (!multi && path.length >= 2) {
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

    // The live position is owned by the effect above and is deliberately not
    // rebuilt here — see the Leaflet engine for why.
    for (const marker of markers) {
      if (marker.kind === "current") continue

      const style = markerStyle(marker)
      const primary = marker.kind === "start" || marker.kind === "destination"
      const count = marker.count ?? 1
      const clustered = count > 1
      // Google sizes symbols by radius in pixels, so the cluster diameters used
      // by the Leaflet engine are halved here to match.
      const scale = clustered ? clusterSize(count) / 2 : primary ? 9 : 6

      const pin = new g.maps.Marker({
        position: { lat: marker.lat, lng: marker.lng },
        map,
        title: marker.label,
        zIndex: clustered ? 600 : primary ? 500 : 1,
        icon: {
          path: g.maps.SymbolPath.CIRCLE,
          scale,
          fillColor: style.color,
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
        label: clustered
          ? {
              text: count > 99 ? "99+" : String(count),
              color: "#0b1026",
              fontSize: count >= 10 ? "13px" : "11px",
              fontWeight: "700",
            }
          : undefined,
      })

      // Same rule as the Leaflet engine: an explicit handler replaces the
      // info window so the caller can render its own detail panel.
      pin.addListener("click", () => {
        if (marker.onClick) {
          marker.onClick()
          return
        }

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
    const fitKey = multi
      ? `multi|${layers.map((r) => r.id).join("-")}|${focus.length}`
      : `${polyline ?? ""}|${focus.length}`
    const current = markers.find((m) => m.kind === "current")

    if (followRef.current && current) {
      // panTo animates; setCenter jumps. Zoom is only forced the first time
      // follow mode engages, so the camera does not re-snap on every fix.
      const zoom = map.getZoom() ?? 0
      if (zoom < 16) map.setZoom(16)
      map.panTo({ lat: current.lat, lng: current.lng })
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
  }, [markers, polyline, alternatePolylines, routeLayers, emergency, follow])

  // A key that is present but rejected still has to render a usable map.
  if (failed) {
    return (
      <LeafletMapView
        markers={markers}
        polyline={polyline}
        alternatePolylines={alternatePolylines}
        routeLayers={routeLayers}
        onSelectRoute={onSelectRoute}
        emergency={emergency}
        className={className}
        follow={follow}
        controlsRef={controlsRef}
        onUserInteract={onUserInteract}
        hideDefaultZoom={hideDefaultZoom}
        heading={heading}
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
    incident: "Incident",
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
