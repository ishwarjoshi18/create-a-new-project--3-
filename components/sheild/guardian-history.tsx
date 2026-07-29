// Guardian-side history.
//
// Two things a guardian could not previously see at all: what happened on past
// journeys, and whether emergencies were resolved. Both come from the fields
// the dashboard endpoint now projects — nothing here is inferred.

import { useState } from "react"
import {
  Siren,
  CheckCircle2,
  Clock,
  MapPin,
  Flag,
  Play,
  X,
  History as HistoryIcon,
  ShieldAlert,
} from "lucide-react"

import { JourneyReplay } from "@/components/sheild/journey-replay"
import { formatDistance, formatDuration } from "@/lib/geo"
import { cn } from "@/lib/utils"
import type { EmergencyRecord, Journey } from "@/lib/types"

// ==========================================
// Emergency history
// ==========================================

export function EmergencyHistory({
  records,
  className,
}: {
  records: EmergencyRecord[]
  className?: string
}) {
  return (
    <section
      className={cn("rounded-2xl glass p-5", className)}
      aria-label="Emergency history"
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <ShieldAlert className="size-4 text-rose-300" />
          Emergency history
        </h2>
        {records.length > 0 && (
          <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[0.65rem] font-semibold text-rose-200">
            {records.length}
          </span>
        )}
      </header>

      {records.length === 0 ? (
        <p className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-xs leading-relaxed text-muted-foreground">
          <CheckCircle2 className="mr-1.5 inline size-3.5 text-emerald-300" />
          No emergency has ever been raised on a journey you protect.
        </p>
      ) : (
        <ol className="mt-3 space-y-2.5">
          {records.map((record) => (
            <li
              key={record.journeyId}
              className="rounded-xl border border-rose-500/30 bg-rose-500/[0.07] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-rose-100">
                  <Siren className="size-3.5" />
                  {record.emergencyTime
                    ? new Date(record.emergencyTime).toLocaleString([], {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Time not recorded"}
                </span>

                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.62rem] font-semibold ring-1",
                    record.resolvedSafely
                      ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/40"
                      : "bg-amber-400/10 text-amber-300 ring-amber-400/40",
                  )}
                >
                  {record.resolvedSafely ? (
                    <>
                      <CheckCircle2 className="size-3" />
                      Ended safely
                    </>
                  ) : (
                    "No safe arrival confirmed"
                  )}
                </span>
              </div>

              <p className="mt-1.5 truncate text-[0.7rem] text-muted-foreground">
                {record.from || "Unknown start"} → {record.to || "Unknown destination"}
              </p>

              {record.resolvedInSeconds != null && (
                <p className="mt-1 flex items-center gap-1 text-[0.65rem] text-muted-foreground">
                  <Clock className="size-3 text-secondary" />
                  Resolved in {formatDuration(record.resolvedInSeconds)}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

// ==========================================
// Past journeys with replay
// ==========================================

export function GuardianJourneyHistory({
  journeys,
  className,
}: {
  journeys: Journey[]
  className?: string
}) {
  const [replaying, setReplaying] = useState<Journey | null>(null)

  return (
    <section
      className={cn("rounded-2xl glass p-5", className)}
      aria-label="Past journeys"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        <HistoryIcon className="size-4 text-secondary" />
        Past journeys
      </h2>

      {journeys.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          No completed journeys yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {journeys.slice(0, 6).map((journey) => (
            <li key={journey._id}>
              <button
                type="button"
                onClick={() => setReplaying(journey)}
                className="group w-full rounded-xl border border-border bg-input/25 p-3 text-left transition-colors hover:border-secondary/45"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {journey.startedAt
                      ? new Date(journey.startedAt).toLocaleString([], {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Date unavailable"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[0.65rem] font-medium text-secondary opacity-0 transition-opacity group-hover:opacity-100">
                    <Play className="size-3" />
                    Replay
                  </span>
                </div>

                <p className="mt-1.5 flex items-center gap-1.5 truncate text-xs text-foreground">
                  <MapPin className="size-3 shrink-0 text-secondary" />
                  {journey.startLocation?.address ?? "Unknown start"}
                </p>
                <p className="flex items-center gap-1.5 truncate text-xs text-foreground">
                  <Flag className="size-3 shrink-0 text-secondary" />
                  {journey.destination?.address ?? "Unknown destination"}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.65rem] text-muted-foreground">
                  {journey.distanceMeters > 0 && (
                    <span>{formatDistance(journey.distanceMeters)}</span>
                  )}
                  {journey.durationSeconds > 0 && (
                    <span>{formatDuration(journey.durationSeconds)}</span>
                  )}
                  {journey.hadEmergency && (
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <Siren className="size-3" />
                      SOS
                    </span>
                  )}
                  {journey.safeArrivalConfirmed && (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="size-3" />
                      Safe
                    </span>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {replaying && (
        <ReplayDialog journey={replaying} onClose={() => setReplaying(null)} />
      )}
    </section>
  )
}

function ReplayDialog({
  journey,
  onClose,
}: {
  journey: Journey
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-[85] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close replay"
        onClick={onClose}
        className="absolute inset-0 bg-background/75 backdrop-blur-sm"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Journey replay"
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-border bg-[#0d1230]/97 backdrop-blur-2xl sm:rounded-3xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold tracking-tight">
              Journey replay
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {journey.startedAt
                ? new Date(journey.startedAt).toLocaleString()
                : "Date unavailable"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close replay"
            autoFocus
            className="shrink-0 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5">
          <JourneyReplay journey={journey} />
        </div>
      </div>
    </div>
  )
}
