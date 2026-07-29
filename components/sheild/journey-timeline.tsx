// Smart Journey Timeline (Module 1).
//
// Everything that happened on a journey, in order, updating live over
// Socket.IO. Used on the live tracking screen (where it is a running log) and
// on the Journey Summary (where it is a record).
//
// Icons arrive from the backend as lucide-react NAMES rather than components,
// because the timeline is also rendered into the exported PDF and read by the
// summary — a server-chosen icon keeps all three consistent. The name is
// resolved against an explicit allow-list below rather than by indexing the
// whole lucide barrel, which would defeat tree-shaking and pull every icon in
// the library into the bundle.

import { memo, useEffect, useMemo, useState } from "react"
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Eye,
  FilePlus2,
  Flag,
  GitBranch,
  HeartPulse,
  MapPin,
  Navigation,
  Route as RouteIcon,
  ShieldCheck,
  Siren,
  Sparkles,
  TrendingUp,
  UserCheck,
} from "lucide-react"

import { api } from "@/lib/api"
import { RT, useRealtime, useRealtimeEvent } from "@/lib/realtime"
import { cn } from "@/lib/utils"
import type { TimelineEvent, TimelineSeverity } from "@/lib/types"

import { CardSkeleton, ErrorState } from "./states"
import { formatStamp } from "./notification-inbox"

// The only icons a timeline row can use. Anything unknown falls back to a dot,
// so a new backend event type degrades rather than crashing the screen.
const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  FilePlus2,
  Navigation,
  Route: RouteIcon,
  UserCheck,
  Flag,
  GitBranch,
  TrendingUp,
  Sparkles,
  Eye,
  Siren,
  ShieldCheck,
  HeartPulse,
  CheckCircle2,
  AlertTriangle,
  Circle,
}

const TONE_TEXT: Record<TimelineSeverity, string> = {
  info: "text-secondary",
  success: "text-emerald-300",
  warning: "text-amber-300",
  danger: "text-rose-300",
}

const TONE_RING: Record<TimelineSeverity, string> = {
  info: "border-secondary/40 bg-secondary/10",
  success: "border-emerald-400/40 bg-emerald-400/10",
  warning: "border-amber-400/40 bg-amber-400/10",
  danger: "border-rose-500/50 bg-rose-500/12",
}

const TONE_LINE: Record<TimelineSeverity, string> = {
  info: "bg-secondary/30",
  success: "bg-emerald-400/30",
  warning: "bg-amber-400/30",
  danger: "bg-rose-400/40",
}

export function JourneyTimeline({
  journeyId,
  // Which session signs the read. A guardian watching a journey uses their own
  // token; the backend checks they are linked to the traveller.
  role = "user",
  // Pre-loaded events (the Journey Summary already has them), which skips the
  // fetch entirely. Live updates still apply on top.
  events: provided,
  className,
  // Caps the rendered rows with a "show all" toggle. A long journey can
  // produce a hundred events and the live screen should not become a wall.
  collapseAfter = 0,
}: {
  journeyId: string
  role?: "user" | "guardian"
  events?: TimelineEvent[]
  className?: string
  collapseAfter?: number
}) {
  const [events, setEvents] = useState<TimelineEvent[]>(provided ?? [])
  const [loading, setLoading] = useState(!provided)
  const [error, setError] = useState("")
  const [expanded, setExpanded] = useState(false)

  // Keep in step when the parent supplies a newer array.
  useEffect(() => {
    if (provided) setEvents(provided)
  }, [provided])

  useEffect(() => {
    if (provided || !journeyId) return

    let cancelled = false
    setLoading(true)
    setError("")

    api
      .getJourneyTimeline(journeyId, role)
      .then((result) => {
        if (!cancelled) setEvents(result.timeline)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Couldn't load the timeline.")
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [journeyId, role, provided])

  // ==========================================
  // Live updates
  // ==========================================

  useRealtime(role)

  useRealtimeEvent<{ journeyId?: string; event?: TimelineEvent }>(
    role,
    RT.TIMELINE_EVENT,
    (payload) => {
      const incoming = payload?.event
      if (!incoming || payload.journeyId !== journeyId) return

      setEvents((prev) => {
        // The socket can beat an in-flight fetch, or a reconnect can replay.
        if (prev.some((e) => e._id === incoming._id)) return prev

        // Inserted in timestamp order rather than appended: an event's `at` is
        // when it HAPPENED, and a client reporting a deviation late would
        // otherwise land out of sequence.
        const next = [...prev, incoming]
        next.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
        return next
      })
    },
  )

  const visible = useMemo(() => {
    if (!collapseAfter || expanded || events.length <= collapseAfter) return events
    // The most RECENT events are what matter on a live screen.
    return events.slice(-collapseAfter)
  }, [events, collapseAfter, expanded])

  const hidden = events.length - visible.length

  if (loading) return <CardSkeleton className={cn("h-48", className)} />

  if (error) {
    return <ErrorState message={error} />
  }

  if (!events.length) {
    return (
      <p className={cn("py-6 text-center text-sm text-muted-foreground", className)}>
        No timeline events recorded yet.
      </p>
    )
  }

  return (
    <div className={className}>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mb-3 w-full rounded-xl border border-border bg-input/25 px-3 py-2 text-xs font-medium text-secondary transition-colors hover:bg-input/40"
        >
          Show {hidden} earlier event{hidden === 1 ? "" : "s"}
        </button>
      )}

      <ol className="relative">
        {visible.map((event, index) => (
          <TimelineRow
            key={event._id}
            event={event}
            last={index === visible.length - 1}
          />
        ))}
      </ol>
    </div>
  )
}

const TimelineRow = memo(function TimelineRow({
  event,
  last,
}: {
  event: TimelineEvent
  last: boolean
}) {
  const Icon = ICONS[event.icon] ?? Circle

  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {/* Connector. Hidden on the final row so the line does not dangle. */}
      {!last && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute left-[1.05rem] top-9 h-[calc(100%-1.5rem)] w-px",
            TONE_LINE[event.severity],
          )}
        />
      )}

      <span
        className={cn(
          "z-10 flex size-[2.1rem] shrink-0 items-center justify-center rounded-full border",
          TONE_RING[event.severity],
          TONE_TEXT[event.severity],
        )}
      >
        <Icon className="size-4" />
      </span>

      <div className="min-w-0 flex-1 pt-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <p className="text-sm font-medium leading-snug tracking-tight text-foreground">
            {event.title}
          </p>
          <time
            dateTime={event.at}
            className="shrink-0 text-[0.68rem] text-muted-foreground"
            title={new Date(event.at).toLocaleString()}
          >
            {formatStamp(new Date(event.at).getTime())}
          </time>
        </div>

        {event.description && (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {event.description}
          </p>
        )}

        {event.location?.address && (
          <p className="mt-1 inline-flex items-center gap-1 text-[0.68rem] text-muted-foreground">
            <MapPin className="size-3" />
            {event.location.address}
          </p>
        )}
      </div>
    </li>
  )
})
