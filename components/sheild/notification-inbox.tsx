// Notification Center.
//
// The bell and its panel: everything SHEild has told you this session, grouped
// by category, with an unread count, mark-as-read and clear-all. The toast
// stack in notification-center.tsx is unchanged and still handles the moment
// an alert arrives; this is where it goes afterwards.

import { memo, useEffect, useMemo, useRef, useState } from "react"
import {
  Bell,
  BellOff,
  X,
  Info,
  CheckCircle2,
  AlertTriangle,
  Siren,
  Navigation,
  Sparkles,
  Users,
  CloudRain,
  Route as RouteIcon,
  CheckCheck,
  Trash2,
} from "lucide-react"

import {
  CATEGORIES,
  clearNotifications,
  markAllRead,
  markRead,
  useNotifications,
  useUnreadCount,
  type AppNotification,
  type NotificationCategory,
  type NotificationTone,
} from "@/lib/notifications"
import { cn } from "@/lib/utils"

const TONE_TEXT: Record<NotificationTone, string> = {
  info: "text-secondary",
  success: "text-emerald-300",
  warning: "text-amber-300",
  danger: "text-rose-300",
}

const TONE_DOT: Record<NotificationTone, string> = {
  info: "bg-secondary",
  success: "bg-emerald-400",
  warning: "bg-amber-400",
  danger: "bg-rose-400",
}

const CATEGORY_ICON: Record<NotificationCategory, React.ReactNode> = {
  journey: <RouteIcon className="size-3.5" />,
  guardian: <Users className="size-3.5" />,
  ai: <Sparkles className="size-3.5" />,
  navigation: <Navigation className="size-3.5" />,
  emergency: <Siren className="size-3.5" />,
  weather: <CloudRain className="size-3.5" />,
}

const TONE_ICON: Record<NotificationTone, React.ReactNode> = {
  info: <Info className="size-4" />,
  success: <CheckCircle2 className="size-4" />,
  warning: <AlertTriangle className="size-4" />,
  danger: <Siren className="size-4" />,
}

type Filter = "all" | "unread" | NotificationCategory

// How many rows render before "show more".
const PAGE_SIZE = 20

export function NotificationInbox({
  className,
  // The panel is wider than the sidebar rail it sometimes hangs off, so it can
  // be anchored to whichever edge leaves it on screen.
  align = "right",
}: {
  className?: string
  align?: "left" | "right"
}) {
  const all = useNotifications()
  const unread = useUnreadCount()

  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<Filter>("all")
  const panelRef = useRef<HTMLDivElement | null>(null)

  // Escape closes, and a click anywhere outside dismisses the panel — it sits
  // over the map, so it must never trap the user.
  useEffect(() => {
    if (!open) return

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    function onPointer(event: MouseEvent) {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false)
    }

    document.addEventListener("keydown", onKey)
    // Deferred so the click that opened the panel does not immediately close it.
    const id = setTimeout(() => document.addEventListener("mousedown", onPointer), 0)

    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("mousedown", onPointer)
      clearTimeout(id)
    }
  }, [open])

  const counts = useMemo(() => {
    const byCategory = new Map<NotificationCategory, number>()
    for (const n of all) {
      byCategory.set(n.category, (byCategory.get(n.category) ?? 0) + 1)
    }
    return byCategory
  }, [all])

  const matching = useMemo(() => {
    if (filter === "all") return all
    if (filter === "unread") return all.filter((n) => !n.read)
    return all.filter((n) => n.category === filter)
  }, [all, filter])

  // The feed holds up to 100 entries. Rendering all of them rebuilt a
  // hundred rows on every notification — during a journey that is every few
  // seconds — for rows nobody had scrolled to. A page at a time keeps the
  // panel cheap without hiding anything.
  const [shown, setShown] = useState(PAGE_SIZE)

  // Any filter change starts the list over.
  useEffect(() => {
    setShown(PAGE_SIZE)
  }, [filter])

  const visible = useMemo(() => matching.slice(0, shown), [matching, shown])
  const remaining = matching.length - visible.length

  return (
    <div ref={panelRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={
          unread > 0
            ? `Notifications, ${unread} unread`
            : "Notifications"
        }
        className={cn(
          "relative inline-flex size-10 items-center justify-center rounded-xl border transition-colors",
          open
            ? "border-secondary/60 bg-secondary/15 text-secondary"
            : "border-border bg-input/30 text-muted-foreground hover:border-secondary/40 hover:text-foreground",
        )}
      >
        <Bell className="size-[1.1rem]" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-w-[1.15rem] items-center justify-center rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-1 text-[0.62rem] font-bold leading-[1.15rem] text-white shadow-[0_0_12px_-2px_rgba(236,72,153,0.9)]">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification centre"
          className={cn(
            "absolute z-[90] mt-2 flex max-h-[70vh] w-[min(22rem,calc(100vw-2rem))] animate-pop-in flex-col overflow-hidden rounded-2xl border border-border bg-[#0d1230]/97 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95)] backdrop-blur-2xl",
            align === "left" ? "left-0" : "right-0",
          )}
        >
          <header className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold tracking-tight">Notifications</p>
              <p className="text-[0.7rem] text-muted-foreground">
                {unread > 0 ? `${unread} unread` : "All caught up"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={markAllRead}
                disabled={unread === 0}
                aria-label="Mark all as read"
                title="Mark all as read"
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground disabled:opacity-35 disabled:hover:bg-transparent"
              >
                <CheckCheck className="size-4" />
              </button>
              <button
                type="button"
                onClick={clearNotifications}
                disabled={all.length === 0}
                aria-label="Clear all notifications"
                title="Clear all"
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-35 disabled:hover:bg-transparent"
              >
                <Trash2 className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
          </header>

          {/* Categories */}
          <div className="flex gap-1.5 overflow-x-auto border-b border-border/60 px-3 py-2.5">
            <Chip
              label="All"
              count={all.length}
              active={filter === "all"}
              onClick={() => setFilter("all")}
            />
            <Chip
              label="Unread"
              count={unread}
              active={filter === "unread"}
              onClick={() => setFilter("unread")}
            />
            {CATEGORIES.map((category) => (
              <Chip
                key={category.value}
                label={category.label}
                icon={CATEGORY_ICON[category.value]}
                count={counts.get(category.value) ?? 0}
                active={filter === category.value}
                onClick={() => setFilter(category.value)}
              />
            ))}
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            {visible.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <BellOff className="mx-auto size-7 text-muted-foreground/45" />
                <p className="mt-2.5 text-sm font-medium text-foreground">
                  Nothing here
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {filter === "all"
                    ? "Journey, guardian and safety alerts will appear here."
                    : "No alerts in this category yet."}
                </p>
              </div>
            ) : (
              <>
                <ul className="divide-y divide-border/45">
                  {visible.map((notification) => (
                    <NotificationRow key={notification.id} notification={notification} />
                  ))}
                </ul>
                {remaining > 0 && (
                  <button
                    type="button"
                    onClick={() => setShown((n) => n + PAGE_SIZE)}
                    className="w-full border-t border-border/45 px-4 py-2.5 text-xs font-medium text-secondary transition-colors hover:bg-white/[0.04]"
                  >
                    Show {Math.min(remaining, PAGE_SIZE)} more
                    <span className="text-muted-foreground"> · {remaining} older</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Chip({
  label,
  icon,
  count,
  active,
  onClick,
}: {
  label: string
  icon?: React.ReactNode
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
        active
          ? "border-secondary/60 bg-secondary/15 text-secondary"
          : "border-border bg-input/25 text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
      {count > 0 && (
        <span className="rounded-full bg-white/10 px-1.5 text-[0.62rem] font-semibold">
          {count}
        </span>
      )}
    </button>
  )
}

const NotificationRow = memo(function NotificationRow({
  notification,
}: {
  notification: AppNotification
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => markRead(notification.id)}
        className={cn(
          "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.04]",
          !notification.read && "bg-primary/[0.06]",
        )}
      >
        <span className={cn("mt-0.5 shrink-0", TONE_TEXT[notification.tone])}>
          {TONE_ICON[notification.tone]}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className="text-sm font-medium leading-snug tracking-tight text-foreground">
              {notification.title}
            </span>
            {!notification.read && (
              <span
                aria-label="Unread"
                className={cn(
                  "mt-1.5 size-1.5 shrink-0 rounded-full",
                  TONE_DOT[notification.tone],
                )}
              />
            )}
          </span>

          {notification.body && (
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
              {notification.body}
            </span>
          )}

          <span className="mt-1.5 flex items-center gap-2 text-[0.65rem] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-input/30 px-1.5 py-0.5 capitalize">
              {CATEGORY_ICON[notification.category]}
              {notification.category}
            </span>
            <time dateTime={new Date(notification.at).toISOString()}>
              {formatStamp(notification.at)}
            </time>
          </span>
        </span>
      </button>
    </li>
  )
})

// Timestamps are shown on every alert: "when" is the first thing a guardian
// asks. Recent items read as relative time, older ones as a clock time.
export function formatStamp(at: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 45) return "just now"

  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`

  const date = new Date(at)
  const sameDay = new Date(now).toDateString() === date.toDateString()

  const clock = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  return sameDay ? clock : `${date.toLocaleDateString([], { day: "numeric", month: "short" })} · ${clock}`
}
