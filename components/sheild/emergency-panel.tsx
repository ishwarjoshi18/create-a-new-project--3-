// Emergency response panel.
//
// Everything that has to be one tap away once an SOS is live: how long it has
// been running, who has acknowledged it, where the nearest help is, and a
// running record of what happened.
//
// The evidence timeline records only what SHEild actually observes — SOS
// raised, guardian acknowledged, position fixes, connectivity changes. It is
// deliberately not a chain of custody: it lives in the browser for the length
// of the emergency, and the panel says so rather than implying it is admissible.

import { useEffect, useMemo, useRef, useState } from "react"
import {
  Siren,
  Timer,
  Phone,
  Navigation2,
  Building2,
  Cross,
  ShieldCheck,
  Video,
  Mic,
  CircleDot,
  Info,
  MapPin,
  Wifi,
  WifiOff,
  CheckCircle2,
} from "lucide-react"

import { formatDistance } from "@/lib/geo"
import { cn } from "@/lib/utils"
import type { NearbyPlace } from "@/lib/types"

// ==========================================
// Emergency timer
// ==========================================

export function EmergencyTimer({
  startedAt,
  className,
}: {
  startedAt: number | null
  className?: string
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (startedAt == null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [startedAt])

  if (startedAt == null) return null

  const seconds = Math.max(0, Math.round((now - startedAt) / 1000))
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)

  const text =
    hours > 0
      ? `${hours}:${String(minutes % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`
      : `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-rose-400/50 bg-rose-500/15 px-3 py-1.5 font-mono text-xs font-semibold text-rose-100",
        className,
      )}
      // Announced once a minute rather than every tick, so a screen reader is
      // not reciting seconds during an emergency.
      role="timer"
      aria-live="off"
    >
      <Timer className="size-3.5" aria-hidden="true" />
      {text}
      <span className="sr-only">
        Emergency active for {minutes} minute{minutes === 1 ? "" : "s"}
      </span>
    </span>
  )
}

// ==========================================
// Evidence timeline
// ==========================================

export type EvidenceEntry = {
  id: string
  kind: "sos" | "location" | "guardian" | "network" | "note" | "recording"
  label: string
  detail?: string
  at: number
}

const EVIDENCE_ICON: Record<EvidenceEntry["kind"], React.ReactNode> = {
  sos: <Siren className="size-3" />,
  location: <MapPin className="size-3" />,
  guardian: <ShieldCheck className="size-3" />,
  network: <Wifi className="size-3" />,
  note: <Info className="size-3" />,
  recording: <CircleDot className="size-3" />,
}

const EVIDENCE_TONE: Record<EvidenceEntry["kind"], string> = {
  sos: "bg-rose-500/20 text-rose-300 ring-rose-500/50",
  location: "bg-primary/20 text-secondary ring-primary/45",
  guardian: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/45",
  network: "bg-amber-400/15 text-amber-300 ring-amber-400/45",
  note: "bg-muted/40 text-muted-foreground ring-border",
  recording: "bg-rose-500/15 text-rose-200 ring-rose-500/40",
}

export function EvidenceTimeline({
  entries,
  className,
}: {
  entries: EvidenceEntry[]
  className?: string
}) {
  return (
    <section
      className={cn("rounded-2xl border border-rose-500/30 bg-rose-500/[0.06] p-4", className)}
      aria-label="Evidence timeline"
    >
      <h3 className="flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-rose-200">
        <Siren className="size-3.5" />
        Evidence timeline
      </h3>

      {entries.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Nothing recorded yet.
        </p>
      ) : (
        <ol className="mt-3 max-h-56 space-y-2.5 overflow-y-auto overscroll-contain pr-1">
          {entries.map((entry) => (
            <li key={entry.id} className="flex gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ring-1",
                  EVIDENCE_TONE[entry.kind],
                )}
              >
                {EVIDENCE_ICON[entry.kind]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-xs font-medium leading-snug text-foreground">
                  {entry.label}
                  <time
                    dateTime={new Date(entry.at).toISOString()}
                    className="font-mono text-[0.62rem] font-normal text-muted-foreground"
                  >
                    {new Date(entry.at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </time>
                </p>
                {entry.detail && (
                  <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                    {entry.detail}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      <p className="mt-3 border-t border-rose-500/20 pt-2 text-[0.62rem] leading-relaxed text-muted-foreground">
        Held in this browser for the length of the emergency. SHEild does not
        upload it, so treat it as a prompt for your own account of events, not
        as a legal record.
      </p>
    </section>
  )
}

// ==========================================
// Recording
// ==========================================

/**
 * Placeholder for emergency capture.
 *
 * Deliberately does not start a MediaRecorder. Recording during an emergency
 * is only worth anything if the file survives the phone — which needs upload,
 * storage and a retention policy that this build has none of. Starting a
 * recording that silently dies with the tab would be worse than not offering
 * one, so this arms the intent, timestamps it into the evidence timeline, and
 * states plainly what it does and does not do.
 */
export function RecordingPlaceholder({
  armed,
  onToggle,
  className,
}: {
  armed: boolean
  onToggle: (armed: boolean) => void
  className?: string
}) {
  const [elapsed, setElapsed] = useState(0)
  const startedRef = useRef<number | null>(null)

  useEffect(() => {
    if (!armed) {
      startedRef.current = null
      setElapsed(0)
      return
    }
    startedRef.current = Date.now()
    const id = setInterval(() => {
      if (startedRef.current) {
        setElapsed(Math.round((Date.now() - startedRef.current) / 1000))
      }
    }, 1000)
    return () => clearInterval(id)
  }, [armed])

  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        armed ? "border-rose-500/50 bg-rose-500/10" : "border-border bg-input/25",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Video className="size-4 text-rose-300" />
            Emergency capture
          </p>
          <p className="mt-1 text-[0.68rem] leading-relaxed text-muted-foreground">
            {armed
              ? "Armed. Your phone's own recorder is not running — this marks the moment in your timeline so you know exactly when to start one."
              : "Marks the moment in your evidence timeline. This build does not capture audio or video: without upload and retention, a recording that dies with the tab is worth nothing."}
          </p>
        </div>

        {armed && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-rose-500/20 px-2.5 py-1 font-mono text-[0.65rem] font-semibold text-rose-100">
            <span className="size-1.5 animate-pulse rounded-full bg-rose-400 motion-reduce:animate-none" />
            {String(Math.floor(elapsed / 60)).padStart(2, "0")}:
            {String(elapsed % 60).padStart(2, "0")}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => onToggle(!armed)}
        aria-pressed={armed}
        className={cn(
          "mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors",
          armed
            ? "bg-rose-500/20 text-rose-100 hover:bg-rose-500/30"
            : "border border-border text-muted-foreground hover:border-rose-500/40 hover:text-rose-200",
        )}
      >
        <Mic className="size-4" />
        {armed ? "Stop marking" : "Mark capture start"}
      </button>
    </div>
  )
}

// ==========================================
// Nearest help
// ==========================================

export function HelpCard({
  kind,
  place,
  tel,
  fromLat,
  fromLng,
}: {
  kind: "police" | "hospital"
  place?: NearbyPlace
  tel: string
  fromLat?: number | null
  fromLng?: number | null
}) {
  const police = kind === "police"
  const meters = useMemo(() => {
    if (!place?.latitude || !place?.longitude || fromLat == null || fromLng == null) {
      return null
    }
    const R = 6371000
    const toRad = (d: number) => (d * Math.PI) / 180
    const dLat = toRad(place.latitude - fromLat)
    const dLng = toRad(place.longitude - fromLng)
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(fromLat)) * Math.cos(toRad(place.latitude)) * Math.sin(dLng / 2) ** 2
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
  }, [place, fromLat, fromLng])

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl"
        style={{
          background: police ? "#60A5FA22" : "#F8717122",
          color: police ? "#60A5FA" : "#F87171",
        }}
      >
        {police ? <Building2 className="size-4" /> : <Cross className="size-4" />}
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-[0.65rem] uppercase tracking-wide text-rose-200/80">
          Nearest {police ? "police" : "hospital"}
        </p>
        <p className="truncate text-sm font-medium text-foreground">
          {place?.name ?? "No nearby record"}
        </p>
        {meters != null && (
          <p className="text-[0.68rem] font-medium text-secondary">
            {formatDistance(meters)} away
          </p>
        )}
        {place?.address && (
          <p className="truncate text-xs text-muted-foreground">{place.address}</p>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5">
        <a
          href={`tel:${tel}`}
          aria-label={`Call ${police ? "police" : "ambulance"} on ${tel}`}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-400/50 px-2.5 text-[0.68rem] font-semibold text-rose-100 transition-colors hover:bg-rose-500/20"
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
            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-rose-400/50 px-2.5 text-rose-100 transition-colors hover:bg-rose-500/20"
          >
            <Navigation2 className="size-3.5" />
          </a>
        )}
      </div>
    </div>
  )
}

// ==========================================
// Acknowledgement
// ==========================================

export function AcknowledgementStatus({
  acknowledged,
  guardiansOnline,
}: {
  acknowledged: { name: string; at: number } | null
  guardiansOnline: number
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1",
        acknowledged
          ? "bg-emerald-500/10 ring-emerald-500/40"
          : guardiansOnline > 0
            ? "bg-amber-400/10 ring-amber-400/40"
            : "bg-rose-500/10 ring-rose-500/40",
      )}
      role="status"
      aria-live="polite"
    >
      {acknowledged ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-300" />
      ) : guardiansOnline > 0 ? (
        <Wifi className="mt-0.5 size-4 shrink-0 text-amber-300" />
      ) : (
        <WifiOff className="mt-0.5 size-4 shrink-0 text-rose-300" />
      )}

      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">
          {acknowledged
            ? `${acknowledged.name} has acknowledged your emergency`
            : guardiansOnline > 0
              ? `${guardiansOnline} guardian${guardiansOnline === 1 ? " is" : "s are"} watching — none has acknowledged yet`
              : "No guardian is online right now"}
        </p>
        <p className="mt-0.5 text-[0.66rem] leading-relaxed text-muted-foreground">
          {acknowledged
            ? `Acknowledged at ${new Date(acknowledged.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
            : "Call them directly — an alert they have not opened is not help."}
        </p>
      </div>
    </div>
  )
}
