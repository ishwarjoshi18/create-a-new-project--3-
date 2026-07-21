// Renders the in-app notification feed.
//
// Anchored top-centre so it never collides with the navigation banner above it
// or the floating AI button at the bottom right. Transient items fade out on
// their own; sticky ones wait to be dismissed.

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

const AUTO_DISMISS_MS = 6000
const VISIBLE_STACK = 3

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

export function NotificationCenter({ topOffset = "top-4" }: { topOffset?: string }) {
  // Only this session's live events. The full history lives in the inbox
  // behind the bell, so a reload no longer replays old alerts as toasts.
  const all = useToasts()
  const [expanded, setExpanded] = useState(false)

  const visible = expanded ? all : all.slice(0, VISIBLE_STACK)

  if (!all.length) return null

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 z-[80] flex flex-col items-center gap-2 px-4",
        topOffset,
      )}
      aria-live="polite"
    >
      {visible.map((n) => (
        <NotificationCard key={n.id} notification={n} />
      ))}

      {all.length > VISIBLE_STACK && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-border bg-[#0d1230]/95 px-3 py-1 text-[0.7rem] font-medium text-muted-foreground backdrop-blur-xl transition-colors hover:text-foreground"
        >
          <Bell className="size-3" />
          {expanded
            ? "Show fewer"
            : `${all.length - VISIBLE_STACK} more update${
                all.length - VISIBLE_STACK === 1 ? "" : "s"
              }`}
        </button>
      )}
    </div>
  )
}

function NotificationCard({ notification }: { notification: AppNotification }) {
  const tone = TONE[notification.tone]

  useEffect(() => {
    if (notification.sticky) return
    const id = setTimeout(() => dismiss(notification.id), AUTO_DISMISS_MS)
    return () => clearTimeout(id)
  }, [notification.id, notification.sticky])

  return (
    <div
      role={notification.tone === "danger" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex w-full max-w-md animate-pop-in items-start gap-3 rounded-2xl px-4 py-3 shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] ring-1 backdrop-blur-2xl",
        tone.bg,
        tone.ring,
      )}
    >
      <span className={cn("mt-0.5 shrink-0", tone.text)}>{tone.icon}</span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold tracking-tight text-foreground">
          {notification.title}
        </p>
        {notification.body && (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {notification.body}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => dismiss(notification.id)}
        aria-label={`Dismiss: ${notification.title}`}
        className="shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}
