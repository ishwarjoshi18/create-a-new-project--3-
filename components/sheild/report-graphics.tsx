// Printable graphics for the Journey Report.
//
// Everything here is inline SVG drawn from data the report already has. That
// is a deliberate choice over the two obvious alternatives:
//
//   A tile map (Leaflet / Google) cannot be printed. Tiles are fetched
//   asynchronously, the print dialog does not wait for them, and half of them
//   are `background-image` — which most browsers drop from printed output by
//   default. A report handed to a police station would come out with a grey
//   rectangle where the route should be.
//
//   A Static Maps image would print, but it is a billed Google request per
//   render, it needs the API key in the browser (the whole reason this app
//   proxies geocoding server-side), and it fails to a broken image when
//   billing is off.
//
// Inline SVG is vector, so it prints at printer resolution rather than screen
// resolution; it needs no network, so it cannot be half-loaded when the print
// dialog opens; and it costs nothing. What it gives up is street context — so
// it is labelled as a route shape, not as a map, and the addresses are printed
// beside it.
//
// Lazy-loaded with the report itself: none of this reaches the app bundle
// until someone clicks Export.

import { decodePolyline } from "@/lib/polyline"
import { formatDistance, formatDuration } from "@/lib/geo"
import type { ScoreDeduction, TimelineEvent } from "@/lib/types"

// ==========================================
// Route shape
// ==========================================

const SKETCH_WIDTH = 620
const SKETCH_HEIGHT = 300
const SKETCH_PADDING = 26

/**
 * The journey's route, drawn from its own encoded polyline.
 *
 * Latitude is inverted (SVG y grows downward) and longitude is scaled by
 * cos(latitude), so the shape keeps its real proportions instead of being
 * stretched east-west — an uncorrected plot of Delhi is about 12% too wide.
 */
export function RouteSketch({
  polyline,
  from,
  to,
}: {
  polyline: string
  from?: string
  to?: string
}) {
  const path = polyline ? decodePolyline(polyline) : []

  if (path.length < 2) {
    return (
      <p className="text-[12px] text-[#4b5563]">
        No route geometry was recorded for this journey, so its shape cannot be
        drawn.
      </p>
    )
  }

  const lats = path.map((p) => p.lat)
  const lngs = path.map((p) => p.lng)

  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)

  // Longitude degrees are narrower away from the equator.
  const midLat = (minLat + maxLat) / 2
  const lngScale = Math.cos((midLat * Math.PI) / 180)

  const spanLat = Math.max(maxLat - minLat, 1e-6)
  const spanLng = Math.max((maxLng - minLng) * lngScale, 1e-6)

  const usableWidth = SKETCH_WIDTH - SKETCH_PADDING * 2
  const usableHeight = SKETCH_HEIGHT - SKETCH_PADDING * 2

  // One scale for both axes, so the route is never distorted to fill the box.
  const scale = Math.min(usableWidth / spanLng, usableHeight / spanLat)

  const drawnWidth = spanLng * scale
  const drawnHeight = spanLat * scale
  const offsetX = (SKETCH_WIDTH - drawnWidth) / 2
  const offsetY = (SKETCH_HEIGHT - drawnHeight) / 2

  const project = (lat: number, lng: number) => ({
    x: offsetX + (lng - minLng) * lngScale * scale,
    // Inverted: north is up.
    y: offsetY + (maxLat - lat) * scale,
  })

  const points = path.map((p) => project(p.lat, p.lng))
  const d = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ")

  const start = points[0]
  const end = points[points.length - 1]

  return (
    <div>
      <svg
        viewBox={`0 0 ${SKETCH_WIDTH} ${SKETCH_HEIGHT}`}
        width="100%"
        role="img"
        aria-label={`Route shape from ${from || "the start"} to ${to || "the destination"}`}
        style={{ border: "1px solid #e5e7eb", borderRadius: 8, background: "#fafafa" }}
      >
        {/* Casing, so the line stays legible when the printer renders thin
            strokes lighter than the screen does. */}
        <path
          d={d}
          fill="none"
          stroke="#ffffff"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={d}
          fill="none"
          stroke="#7c3aed"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <circle cx={start.x} cy={start.y} r="6" fill="#7c3aed" stroke="#ffffff" strokeWidth="2" />
        <circle cx={end.x} cy={end.y} r="6" fill="#db2777" stroke="#ffffff" strokeWidth="2" />

        <text x={start.x + 10} y={start.y + 4} fontSize="11" fill="#111827" fontWeight="600">
          Start
        </text>
        <text x={end.x + 10} y={end.y + 4} fontSize="11" fill="#111827" fontWeight="600">
          End
        </text>
      </svg>

      <p className="mt-1.5 text-[10.5px] leading-relaxed text-[#6b7280]">
        Route shape drawn from the journey&apos;s recorded geometry, to scale and
        oriented north-up. It is not a street map — no basemap is included, so
        this report prints and files identically with or without a network
        connection.
      </p>

      {(from || to) && (
        <p className="mt-1 text-[11px] text-[#374151]">
          <strong>Start:</strong> {from || "Not recorded"} · <strong>End:</strong>{" "}
          {to || "Not recorded"}
        </p>
      )}
    </div>
  )
}

// ==========================================
// Score deductions
// ==========================================

const CHART_WIDTH = 620
const BAR_HEIGHT = 18
const BAR_GAP = 8
const LABEL_WIDTH = 240

/**
 * Where the safety score went, as a bar per deduction.
 *
 * Bars are scaled against the largest deduction rather than against the base
 * score, so a journey with several small deductions still shows their relative
 * weight instead of five near-invisible slivers.
 */
export function DeductionChart({
  base,
  deductions,
  score,
}: {
  base: number
  deductions: ScoreDeduction[]
  score: number
}) {
  if (!deductions.length) {
    return (
      <p className="text-[12px] text-[#4b5563]">
        No deductions were applied — the score is the route baseline of {base}.
      </p>
    )
  }

  const largest = Math.max(...deductions.map((d) => d.points), 1)
  const barWidth = CHART_WIDTH - LABEL_WIDTH - 44
  const height = deductions.length * (BAR_HEIGHT + BAR_GAP)

  return (
    <div>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${height}`}
        width="100%"
        role="img"
        aria-label={`Safety score deductions: ${deductions
          .map((d) => `${d.label} minus ${d.points}`)
          .join(", ")}`}
      >
        {deductions.map((deduction, index) => {
          const y = index * (BAR_HEIGHT + BAR_GAP)
          const width = Math.max(3, (deduction.points / largest) * barWidth)

          return (
            <g key={deduction.label}>
              <text
                x="0"
                y={y + BAR_HEIGHT - 5}
                fontSize="11.5"
                fill="#111827"
              >
                {deduction.label.length > 40
                  ? `${deduction.label.slice(0, 39)}…`
                  : deduction.label}
              </text>

              <rect
                x={LABEL_WIDTH}
                y={y}
                width={barWidth}
                height={BAR_HEIGHT}
                fill="#f3f4f6"
                rx="3"
              />
              <rect
                x={LABEL_WIDTH}
                y={y}
                width={width}
                height={BAR_HEIGHT}
                fill="#b91c1c"
                rx="3"
              />

              <text
                x={LABEL_WIDTH + barWidth + 8}
                y={y + BAR_HEIGHT - 5}
                fontSize="11.5"
                fill="#b91c1c"
                fontWeight="600"
              >
                −{deduction.points}
              </text>
            </g>
          )
        })}
      </svg>

      <p className="mt-1.5 text-[11px] text-[#374151]">
        Baseline {base} − {deductions.reduce((sum, d) => sum + d.points, 0)} ={" "}
        <strong>{score}</strong>. Bars are scaled against the largest deduction.
      </p>
    </div>
  )
}

// ==========================================
// Speed and pace
// ==========================================

/**
 * Average against maximum speed, and planned against actual duration.
 *
 * Both pairs are omitted entirely when the underlying figure was not recorded.
 * A bar drawn at zero would read as "she never moved", which is a different
 * claim from "the device never reported it".
 */
export function PaceChart({
  averageSpeedKmh,
  maxSpeedKmh,
  durationSeconds,
  estimatedDurationSeconds,
  distanceMeters,
}: {
  averageSpeedKmh: number | null
  maxSpeedKmh: number | null
  durationSeconds: number
  estimatedDurationSeconds: number | null
  distanceMeters: number
}) {
  const rows: { label: string; value: number; text: string; tone: string }[] = []

  if (averageSpeedKmh != null && maxSpeedKmh != null) {
    const peak = Math.max(averageSpeedKmh, maxSpeedKmh, 1)
    rows.push(
      {
        label: "Average speed",
        value: averageSpeedKmh / peak,
        text: `${averageSpeedKmh} km/h`,
        tone: "#7c3aed",
      },
      {
        label: "Maximum speed",
        value: maxSpeedKmh / peak,
        text: `${maxSpeedKmh} km/h`,
        tone: "#db2777",
      },
    )
  }

  if (durationSeconds > 0 && estimatedDurationSeconds && estimatedDurationSeconds > 0) {
    const peak = Math.max(durationSeconds, estimatedDurationSeconds)
    rows.push(
      {
        label: "Estimated duration",
        value: estimatedDurationSeconds / peak,
        text: formatDuration(estimatedDurationSeconds),
        tone: "#9ca3af",
      },
      {
        label: "Actual duration",
        value: durationSeconds / peak,
        text: formatDuration(durationSeconds),
        tone: durationSeconds > estimatedDurationSeconds * 1.3 ? "#b45309" : "#059669",
      },
    )
  }

  if (!rows.length) {
    return (
      <p className="text-[12px] text-[#4b5563]">
        Speed and pace were not recorded for this journey
        {distanceMeters > 0 ? ` (${formatDistance(distanceMeters)} travelled).` : "."}
      </p>
    )
  }

  const barWidth = CHART_WIDTH - LABEL_WIDTH - 60
  const height = rows.length * (BAR_HEIGHT + BAR_GAP)

  return (
    <svg
      viewBox={`0 0 ${CHART_WIDTH} ${height}`}
      width="100%"
      role="img"
      aria-label={rows.map((row) => `${row.label} ${row.text}`).join(", ")}
    >
      {rows.map((row, index) => {
        const y = index * (BAR_HEIGHT + BAR_GAP)

        return (
          <g key={row.label}>
            <text x="0" y={y + BAR_HEIGHT - 5} fontSize="11.5" fill="#111827">
              {row.label}
            </text>
            <rect
              x={LABEL_WIDTH}
              y={y}
              width={barWidth}
              height={BAR_HEIGHT}
              fill="#f3f4f6"
              rx="3"
            />
            <rect
              x={LABEL_WIDTH}
              y={y}
              width={Math.max(3, row.value * barWidth)}
              height={BAR_HEIGHT}
              fill={row.tone}
              rx="3"
            />
            <text
              x={LABEL_WIDTH + barWidth + 8}
              y={y + BAR_HEIGHT - 5}
              fontSize="11.5"
              fill="#111827"
              fontWeight="600"
            >
              {row.text}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

// ==========================================
// Timeline density
// ==========================================

/**
 * When things happened, as a strip across the journey's own duration.
 *
 * A twenty-row timeline table answers "what happened" but not "when it
 * clustered" — and a run of alerts in one five-minute stretch is exactly the
 * pattern someone reading this report is looking for.
 */
export function TimelineStrip({
  timeline,
  startedAt,
  endedAt,
}: {
  timeline: TimelineEvent[]
  startedAt: string
  endedAt: string | null
}) {
  const start = new Date(startedAt).getTime()
  const end = endedAt ? new Date(endedAt).getTime() : null

  const times = timeline
    .map((event) => new Date(event.at).getTime())
    .filter((time) => Number.isFinite(time))

  if (!times.length || !Number.isFinite(start)) {
    return (
      <p className="text-[12px] text-[#4b5563]">
        No timed events were recorded for this journey.
      </p>
    )
  }

  const last = end ?? Math.max(...times)
  const span = Math.max(last - start, 1)

  const width = CHART_WIDTH
  const height = 56
  const axisY = 34

  const SEVERITY_COLOR: Record<string, string> = {
    info: "#6b7280",
    success: "#059669",
    warning: "#b45309",
    danger: "#b91c1c",
  }

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label={`${timeline.length} events across ${formatDuration(Math.round(span / 1000))} of travel`}
      >
        <line x1="0" y1={axisY} x2={width} y2={axisY} stroke="#d1d5db" strokeWidth="1.5" />

        {timeline.map((event) => {
          const at = new Date(event.at).getTime()
          if (!Number.isFinite(at)) return null

          const x = Math.max(3, Math.min(width - 3, ((at - start) / span) * width))
          const color = SEVERITY_COLOR[event.severity] ?? "#6b7280"

          return (
            <g key={event._id}>
              <line
                x1={x}
                y1={axisY - 12}
                x2={x}
                y2={axisY + 6}
                stroke={color}
                strokeWidth="1.5"
              />
              <circle cx={x} cy={axisY - 14} r="3.5" fill={color} />
            </g>
          )
        })}

        <text x="0" y={height - 4} fontSize="10.5" fill="#6b7280">
          {new Date(start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </text>
        <text x={width} y={height - 4} fontSize="10.5" fill="#6b7280" textAnchor="end">
          {new Date(last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </text>
      </svg>

      <p className="mt-1 text-[10.5px] text-[#6b7280]">
        {timeline.length} event{timeline.length === 1 ? "" : "s"} across{" "}
        {formatDuration(Math.round(span / 1000))}. Red marks emergencies, amber
        warnings, green confirmations.
      </p>
    </div>
  )
}
