// Printable Journey Report (Module 7).
//
// Exported through the browser's own print pipeline (window.print → "Save as
// PDF") rather than a JavaScript PDF library.
//
// That is a deliberate trade. jsPDF + html2canvas is roughly 250–400 kB of
// JavaScript, rasterises text into a bitmap (so the output is unsearchable and
// unselectable), and reimplements pagination badly. The browser's own engine
// produces smaller, selectable, correctly paginated, accessible PDFs, honours
// the user's page size, and costs zero bundle. The only thing it cannot do is
// silently write a file without a dialog — which for an export the user
// explicitly asked for is not a loss.
//
// This whole component is lazy-loaded: nothing here ships until someone
// actually clicks Export.

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { Printer, X } from "lucide-react"

import {
  DeductionChart,
  PaceChart,
  RouteSketch,
  TimelineStrip,
} from "@/components/sheild/report-graphics"
import { formatDistance, formatDuration } from "@/lib/geo"
import { incidentCategory } from "@/lib/incidents"
import type { JourneySummary } from "@/lib/types"

// Scoped to the report only. `@media print` hides the entire app and prints
// this sheet alone, so the sidebar, the map and the AI button never bleed into
// the export.
const PRINT_STYLES = `
@media print {
  /* Everything the app rendered is hidden; only the report prints. */
  body > *:not(#sheild-report-root) { display: none !important; }

  #sheild-report-root {
    position: static !important;
    inset: auto !important;
    background: #fff !important;
    padding: 0 !important;
    overflow: visible !important;
  }

  #sheild-report-sheet {
    box-shadow: none !important;
    border: 0 !important;
    border-radius: 0 !important;
    max-height: none !important;
    overflow: visible !important;
    width: 100% !important;
    max-width: none !important;
  }

  .report-no-print { display: none !important; }

  /* A section split across a page break is unreadable in a printed record. */
  .report-section { break-inside: avoid; page-break-inside: avoid; }
  .report-row { break-inside: avoid; page-break-inside: avoid; }

  /* Charts and the route sketch are SVG, so their fills are content rather
     than CSS backgrounds and survive printing — but only if the browser is
     told not to strip colour. Without this the deduction bars and the route
     line print as empty outlines. */
  #sheild-report-sheet {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  /* A chart cut in half across two pages is worse than one on the next page. */
  #sheild-report-sheet svg { break-inside: avoid; page-break-inside: avoid; }

  @page { margin: 14mm; }
}
`

export function JourneyReport({
  summary,
  onClose,
}: {
  summary: JourneySummary
  onClose: () => void
}) {
  // Escape closes, and the background must not scroll behind the overlay.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
    }

    document.addEventListener("keydown", onKey)

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  const { journey, stats, safety, timeline, incidents, recommendations } = summary

  const generatedAt = new Date().toLocaleString()

  // Rendered in a portal on document.body so the print rule
  // `body > *:not(#sheild-report-root)` can actually hide its siblings — from
  // inside the React tree it would be nested and the selector would not apply.
  return createPortal(
    <>
      <style>{PRINT_STYLES}</style>

      <div
        id="sheild-report-root"
        role="dialog"
        aria-modal="true"
        aria-label="Journey report"
        className="fixed inset-0 z-[200] overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      >
        {/* Toolbar — never printed. */}
        <div className="report-no-print mx-auto mb-4 flex max-w-[820px] items-center justify-between gap-3">
          <p className="text-sm font-medium text-white">Journey report</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-4 py-2 text-sm font-medium text-white transition-transform hover:scale-[1.02]"
            >
              <Printer className="size-4" />
              Print / Save as PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report"
              className="rounded-xl border border-white/20 bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* The sheet. Deliberately light-on-white and system-font: this is a
            document that may be handed to police or an employer, not a screen. */}
        <div
          id="sheild-report-sheet"
          className="mx-auto max-w-[820px] rounded-xl bg-white p-10 text-[13px] leading-relaxed text-[#111827] shadow-2xl"
          style={{ fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif" }}
        >
          {/* ---- Header ---- */}
          <header className="report-section border-b-2 border-[#111827] pb-4">
            <div className="flex items-start justify-between gap-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">SHEild Journey Report</h1>
                <p className="mt-1 text-[12px] text-[#4b5563]">
                  Generated {generatedAt}
                </p>
              </div>
              <div className="text-right text-[12px]">
                <p className="font-semibold">{summary.user?.fullName || "—"}</p>
                <p className="text-[#4b5563]">{summary.user?.sheildId || ""}</p>
              </div>
            </div>
          </header>

          {/* ---- Journey information ---- */}
          <Section title="Journey Information">
            <Grid>
              <Field label="From" value={journey.from || "Not recorded"} />
              <Field label="To" value={journey.to || "Not recorded"} />
              <Field
                label="Started"
                value={new Date(journey.startedAt).toLocaleString()}
              />
              <Field
                label="Arrived"
                value={
                  journey.arrivalTime
                    ? new Date(journey.arrivalTime).toLocaleString()
                    : "Not recorded"
                }
              />
              <Field label="Travel mode" value={journey.travelMode || "Not recorded"} />
              <Field label="Status" value={journey.status} />
              <Field
                label="Safe arrival confirmed"
                value={journey.safeArrivalConfirmed ? "Yes" : "No"}
              />
              <Field
                label="Emergency raised"
                value={journey.hadEmergency ? "Yes" : "No"}
              />
            </Grid>
          </Section>

          {/* ---- Route map ----
              Vector, drawn from the journey's own geometry. A tile map cannot
              be printed: tiles load asynchronously and most browsers drop
              background images from print output, so this would come out as a
              grey rectangle. See report-graphics.tsx. */}
          <Section title="Route Map">
            <RouteSketch
              polyline={journey.polyline}
              from={journey.from}
              to={journey.to}
            />
          </Section>

          {/* ---- Route ---- */}
          {summary.selectedRoute && (
            <Section title="Route">
              <Grid>
                <Field
                  label="Selected route"
                  value={
                    summary.selectedRoute.summary ||
                    `Route ${summary.selectedRoute.routeIndex + 1}`
                  }
                />
                <Field label="Distance" value={summary.selectedRoute.distance || "—"} />
                <Field
                  label="Estimated time"
                  value={summary.selectedRoute.duration || "—"}
                />
                <Field
                  label="Route safety score"
                  value={
                    summary.selectedRoute.safetyScore
                      ? `${summary.selectedRoute.safetyScore}/100`
                      : "Not available"
                  }
                />
                <Field
                  label="Risk level"
                  value={summary.selectedRoute.riskLevel || "Not available"}
                />
                <Field
                  label="Alternatives offered"
                  value={String(Math.max(0, summary.alternatives.length - 1))}
                />
              </Grid>
            </Section>
          )}

          {/* ---- Statistics ---- */}
          <Section title="Journey Statistics">
            <Grid>
              <Field
                label="Total distance"
                value={
                  stats.distanceMeters
                    ? formatDistance(stats.distanceMeters)
                    : "Not recorded"
                }
              />
              <Field
                label="Duration"
                value={
                  stats.durationSeconds
                    ? formatDuration(stats.durationSeconds)
                    : "Not recorded"
                }
              />
              <Field
                label="Average speed"
                value={
                  stats.averageSpeedKmh != null
                    ? `${stats.averageSpeedKmh} km/h`
                    : "Not recorded"
                }
              />
              <Field
                label="Maximum speed"
                value={
                  stats.maxSpeedKmh != null ? `${stats.maxSpeedKmh} km/h` : "Not recorded"
                }
              />
              <Field
                label="Stops taken"
                value={stats.stops != null ? String(stats.stops) : "Not recorded"}
              />
              <Field label="Route deviations" value={String(stats.deviations)} />
              <Field label="AI alerts" value={String(stats.aiAlerts)} />
              <Field label="Guardian check-ins" value={String(stats.guardianCheckIns)} />
              <Field label="SOS triggered" value={String(stats.sosCount)} />
              <Field label="Incidents reported" value={String(stats.incidentCount)} />
            </Grid>

            <h3 className="mt-5 text-[13px] font-semibold">Speed and pace</h3>
            <div className="mt-2">
              <PaceChart
                averageSpeedKmh={stats.averageSpeedKmh}
                maxSpeedKmh={stats.maxSpeedKmh}
                durationSeconds={stats.durationSeconds}
                estimatedDurationSeconds={stats.estimatedDurationSeconds}
                distanceMeters={stats.distanceMeters}
              />
            </div>

            {stats.trackRecorded && stats.trackDiscardedSegments > 0 && (
              <p className="mt-2 text-[11px] text-[#6b7280]">
                {stats.trackDiscardedSegments} of{" "}
                {stats.trackUsableSegments + stats.trackDiscardedSegments} recorded
                segments failed the GPS plausibility filter and were excluded from
                these figures.
              </p>
            )}
          </Section>

          {/* ---- Safety score ---- */}
          <Section title="Safety Score">
            <p className="text-[28px] font-bold leading-none">
              {safety.score}
              <span className="text-[15px] font-normal text-[#6b7280]">/100</span>
              <span className="ml-3 text-[15px] font-semibold">{safety.rating}</span>
            </p>

            {safety.deductions.length > 0 ? (
              <table className="mt-3 w-full border-collapse text-[12px]">
                <tbody>
                  <tr className="border-b border-[#e5e7eb]">
                    <td className="py-1">
                      Route baseline
                      {safety.baseIsFallback && " (no route data — neutral baseline)"}
                    </td>
                    <td className="py-1 text-right font-medium">{safety.base}</td>
                  </tr>
                  {safety.deductions.map((d) => (
                    <tr key={d.label} className="border-b border-[#e5e7eb]">
                      <td className="py-1">{d.label}</td>
                      <td className="py-1 text-right font-medium text-[#b91c1c]">
                        −{d.points}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-1 font-semibold">Final score</td>
                    <td className="py-1 text-right font-semibold">{safety.score}</td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <p className="mt-2 text-[12px] text-[#4b5563]">
                No deductions applied to this journey.
              </p>
            )}

            <div className="mt-4">
              <DeductionChart
                base={safety.base}
                deductions={safety.deductions}
                score={safety.score}
              />
            </div>
          </Section>

          {/* ---- Guardians ---- */}
          <Section title="Guardian Details">
            <Grid>
              <Field label="Guardians in circle" value={String(stats.guardianCount)} />
              <Field label="Guardian check-ins" value={String(stats.guardianCheckIns)} />
              <Field
                label="SOS acknowledged"
                value={
                  !summary.guardianResponse.applicable
                    ? "No SOS on this journey"
                    : summary.guardianResponse.acknowledged
                      ? "Yes"
                      : "No"
                }
              />
              <Field
                label="Response time"
                value={
                  summary.guardianResponse.acknowledged &&
                  summary.guardianResponse.seconds != null
                    ? formatDuration(summary.guardianResponse.seconds)
                    : "—"
                }
              />
            </Grid>
          </Section>

          {/* ---- Emergency events ---- */}
          <Section title="Emergency Events">
            {(() => {
              const emergencies = timeline.filter(
                (e) =>
                  e.type === "sos-triggered" ||
                  e.type === "guardian-acknowledged" ||
                  e.type === "emergency-resolved",
              )

              if (!emergencies.length) {
                return (
                  <p className="text-[12px] text-[#4b5563]">
                    No emergency events were recorded on this journey.
                  </p>
                )
              }

              return (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#111827] text-left">
                      <th className="py-1 pr-3 font-semibold">Time</th>
                      <th className="py-1 pr-3 font-semibold">Event</th>
                      <th className="py-1 font-semibold">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {emergencies.map((event) => (
                      <tr key={event._id} className="report-row border-b border-[#e5e7eb]">
                        <td className="py-1 pr-3 align-top whitespace-nowrap">
                          {new Date(event.at).toLocaleTimeString()}
                        </td>
                        <td className="py-1 pr-3 align-top font-medium">{event.title}</td>
                        <td className="py-1 align-top">{event.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            })()}
          </Section>

          {/* ---- AI summary ---- */}
          <Section title="Summary">
            <p className="text-[12.5px]">{summary.narrative}</p>

            {recommendations.length > 0 && (
              <>
                <h3 className="mt-4 text-[13px] font-semibold">Recommendations</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {recommendations.map((rec) => (
                    <li key={`${rec.kind}-${rec.title}`} className="report-row text-[12px]">
                      <span className="font-medium">{rec.title}</span>
                      <span className="text-[#4b5563]"> — {rec.detail}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>

          {/* ---- Incident reports ---- */}
          <Section title="Incident Reports">
            {incidents.length === 0 ? (
              <p className="text-[12px] text-[#4b5563]">
                No incidents were reported on this journey.
              </p>
            ) : (
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[#111827] text-left">
                    <th className="py-1 pr-3 font-semibold">Time</th>
                    <th className="py-1 pr-3 font-semibold">Category</th>
                    <th className="py-1 pr-3 font-semibold">Location</th>
                    <th className="py-1 font-semibold">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {incidents.map((incident) => (
                    <tr key={incident._id} className="report-row border-b border-[#e5e7eb]">
                      <td className="py-1 pr-3 align-top whitespace-nowrap">
                        {new Date(incident.occurredAt).toLocaleString()}
                      </td>
                      <td className="py-1 pr-3 align-top font-medium">
                        {incidentCategory(incident.category).label}
                      </td>
                      <td className="py-1 pr-3 align-top">
                        {incident.location.address || "—"}
                      </td>
                      <td className="py-1 align-top">{incident.description || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          {/* ---- Timeline ---- */}
          <Section title="Journey Timeline">
            {/* When events clustered, which a twenty-row table cannot show. */}
            <div className="mb-4">
              <TimelineStrip
                timeline={timeline}
                startedAt={journey.startedAt}
                endedAt={journey.endedAt}
              />
            </div>

            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[#111827] text-left">
                  <th className="py-1 pr-3 font-semibold">Time</th>
                  <th className="py-1 pr-3 font-semibold">Event</th>
                  <th className="py-1 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((event) => (
                  <tr key={event._id} className="report-row border-b border-[#e5e7eb]">
                    <td className="py-1 pr-3 align-top whitespace-nowrap">
                      {new Date(event.at).toLocaleTimeString()}
                    </td>
                    <td className="py-1 pr-3 align-top font-medium">{event.title}</td>
                    <td className="py-1 align-top">
                      {event.description}
                      {event.location?.address && (
                        <span className="text-[#6b7280]"> ({event.location.address})</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <footer className="report-section mt-8 border-t border-[#e5e7eb] pt-3 text-[10.5px] text-[#6b7280]">
            <p>
              Generated by SHEild · Journey {journey._id} · Figures marked &ldquo;Not
              recorded&rdquo; were not captured during this journey and have not been
              estimated.
            </p>
          </footer>
        </div>
      </div>
    </>,
    document.body,
  )
}

// ==========================================
// Layout primitives
// ==========================================

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="report-section mt-6">
      <h2 className="mb-2 border-b border-[#d1d5db] pb-1 text-[14px] font-bold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-8 gap-y-1.5">{children}</div>
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="report-row flex justify-between gap-4 border-b border-[#f3f4f6] py-0.5">
      <span className="text-[12px] text-[#4b5563]">{label}</span>
      <span className="text-right text-[12px] font-medium">{value}</span>
    </div>
  )
}
