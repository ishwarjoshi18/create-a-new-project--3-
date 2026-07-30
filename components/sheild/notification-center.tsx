// Renders the in-app notification feed.
//
// Anchored top-centre so it never collides with the navigation banner above it
// or the floating AI button at the bottom right. Exactly one notification is
// ever on screen — anything else waits in a queue and gets its turn the
// moment the current one leaves, whether that is the auto-dismiss timer or
// the user tapping the X. Transient items leave on their own; sticky ones
// wait to be dismissed, same as before — they just no longer share the
// screen with others while they wait.
//
// Two render modes:
//   - default: a page-level fixed banner (Guardian Portal, and anywhere else
//     with no map to anchor to).
//   - embedded: a bare, more compact child meant to be dropped directly
//     inside Live Tracking's own map-relative overlay stack, right below the
//     turn-by-turn instruction — positioning and margins there come from
//     that stack's container, not from this component.

import { useEffect, useState } from "react"
import {
  Bell,
  X,
  Info,
  CheckCircle2,
  AlertTriangle,
  Siren,
} from "lucide-react"

import {
  dismiss,
  useToasts,
  type AppNotification,
  type NotificationTone,
} from "@/lib/notifications"
import { cn } from "@/lib/utils"

const AUTO_DISMISS_MS = 3500
// Drives the queue advance from JS rather than the DOM's `animationend`, so a
// notification still hands off to the next one on a schedule when the OS has
// reduced motion turned on and the CSS animation itself never plays.
const EXIT_MS = 220

const TONE: Record<
  NotificationTone,
  { ring: string; bg: string; text: string; icon: React.ReactNode }
> = {
  info: {
    ring: "ring-primary/40",
    bg: "bg-[#141a3d]/95",
    text: "text-secondary",
    icon: <Info className="size-4" />,
  },
  success: {
    ring: "ring-emerald-500/40",
    bg: "bg-[#0f2320]/95",
    text: "text-emerald-300",
    icon: <CheckCircle2 className="size-4" />,
  },
  warning: {
    ring: "ring-amber-400/40",
    bg: "bg-[#241c0d]/95",
    text: "text-amber-300",
    icon: <AlertTriangle className="size-4" />,
  },
  danger: {
    ring: "ring-rose-500/50",
    bg: "bg-[#2a0f18]/95",
    text: "text-rose-300",
    icon: <Siren className="size-4" />,
  },
}

export function NotificationCenter({
  topOffset = "top-4",
  embedded = false,
  paused = false,
}: {
  topOffset?: string
  // Renders as a bare, compact child instead of its own fixed page banner —
  // used inside Live Tracking's map overlay stack.
  embedded?: boolean
  // Held back while something else has a stronger claim on the same slot
  // (Live Tracking's reroute banner). The queue keeps advancing quietly in
  // the background and resumes the instant this turns false — nothing is
  // lost, it just doesn't fight for the same space.
  paused?: boolean
}) {
  // Only this session's live events. The full history lives in the inbox
  // behind the bell, so a reload no longer replays old alerts as toasts. The
  // store keeps newest-first, so the oldest still-queued entry — the one that
  // has been waiting longest — is what should show next.
  const queue = useToasts()
  const [current, setCurrent] = useState<AppNotification | null>(null)
  const [exitingId, setExitingId] = useState<string | null>(null)

  // Bring in the next queued notification once nothing is showing. Also
  // covers the current one being removed from the store by something other
  // than this component's own exit flow (e.g. clearNotifications on logout).
  useEffect(() => {
    if (current) {
      const stillQueued = queue.some((n) => n.id === current.id)
      if (!stillQueued && exitingId !== current.id) {
        setCurrent(null)
        setExitingId(null)
      }
      return
    }

    if (exitingId) return

    const next = queue.length ? queue[queue.length - 1] : null
    if (next) setCurrent(next)
  }, [queue, current, exitingId])

  // Auto-dismiss non-sticky notifications after a few seconds. Frozen while
  // paused: a notification held back behind something else's slot should get
  // its full visible time starting from when it actually appears, not expire
  // unseen while hidden.
  useEffect(() => {
    if (!current || current.sticky || exitingId || paused) return
    const id = setTimeout(() => setExitingId(current.id), AUTO_DISMISS_MS)
    return () => clearTimeout(id)
  }, [current, exitingId, paused])

  // Plays the exit animation, then removes the notification from the shared
  // store and clears local state so the effect above can advance the queue.
  useEffect(() => {
    if (!exitingId) return
    const id = setTimeout(() => {
      dismiss(exitingId)
      setCurrent(null)
      setExitingId(null)
    }, EXIT_MS)
    return () => clearTimeout(id)
  }, [exitingId])

  if (paused || !current) return null

  const queuedCount = Math.max(0, queue.length - 1)

  const content = (
    <>
      <NotificationCard
        key={current.id}
        notification={current}
        leaving={exitingId === current.id}
        onDismiss={() => setExitingId(current.id)}
        compact={embedded}
      />

      {queuedCount > 0 && (
        <span
          className={cn(
            "pointer-events-none inline-flex items-center gap-1.5 rounded-full border border-border bg-[#0d1230]/95 font-medium text-muted-foreground backdrop-blur-xl",
            embedded ? "px-2 py-0.5 text-[0.62rem]" : "px-3 py-1 text-[0.7rem]",
          )}
        >
          <Bell className="size-3" />
          {queuedCount} more update{queuedCount === 1 ? "" : "s"}
        </span>
      )}
    </>
  )

  if (embedded) {
    return (
      <div className="pointer-events-none space-y-1.5" aria-live="polite">
        {content}
      </div>
    )
  }

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 z-[80] flex flex-col items-center gap-2 px-4",
        topOffset,
      )}
      aria-live="polite"
    >
      {content}
    </div>
  )
}

function NotificationCard({
  notification,
  leaving,
  onDismiss,
  compact,
}: {
  notification: AppNotification
  leaving: boolean
  onDismiss: () => void
  // Tighter padding/type/width for the map overlay, where every extra pixel
  // of height is pixels the map loses.
  compact?: boolean
}) {
  const tone = TONE[notification.tone]

  return (
    <div
      role={notification.tone === "danger" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex w-full items-start shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] ring-1 backdrop-blur-2xl",
        leaving ? "animate-slide-fade-out" : "animate-slide-fade-in",
        compact
          ? "max-w-xs gap-2.5 rounded-xl px-3 py-2"
          : "max-w-md gap-3 rounded-2xl px-4 py-3",
        tone.bg,
        tone.ring,
      )}
    >
      <span className={cn("mt-0.5 shrink-0", tone.text)}>{tone.icon}</span>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "font-semibold tracking-tight text-foreground",
            compact ? "text-xs" : "text-sm",
          )}
        >
          {notification.title}
        </p>
        {notification.body && (
          <p
            className={cn(
              "mt-0.5 leading-relaxed text-muted-foreground",
              compact ? "text-[0.68rem]" : "text-xs",
            )}
          >
            {notification.body}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={onDismiss}
        aria-label={`Dismiss: ${notification.title}`}
        className={cn(
          "shrink-0 rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground",
          compact ? "p-0.5" : "p-1",
        )}
      >
        <X className={compact ? "size-3" : "size-3.5"} />
      </button>
    </div>
  )
}
