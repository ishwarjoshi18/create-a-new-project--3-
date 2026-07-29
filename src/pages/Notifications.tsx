// Notification screen.
//
// The durable feed from MongoDB — everything SHEild has sent this account,
// surviving reloads and reaching across devices. Distinct from the bell in
// notification-inbox.tsx, which is the live session's in-memory alerts.
//
// Serves BOTH account types from one component: a signed-in guardian reads
// /api/notifications/guardian and a user reads /api/notifications/user. The
// two feeds are identical in shape, and the only real difference is that a
// guardian never receives the action-bearing safety prompts.

import { useCallback, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  Info,
  AlertTriangle,
  Siren,
  MapPin,
  RefreshCw,
  Trash2,
} from "lucide-react"

import { AppPage } from "@/components/sheild/app-page"
import { PushSetup } from "@/components/sheild/push-setup"
import { CardSkeleton, ErrorState, EmptyState, PageLoader } from "@/components/sheild/states"
import { formatStamp } from "@/components/sheild/notification-inbox"
import { api, toErrorMessage } from "@/lib/api"
import { isGuardianAuthenticated, isAuthenticated } from "@/lib/auth"
import { useAsync } from "@/lib/hooks"
import { RT, useRealtime, useRealtimeEvent } from "@/lib/realtime"
import { cn } from "@/lib/utils"
import type { NotificationAction, ServerNotification } from "@/lib/types"

// ==========================================
// Presentation
// ==========================================

const SEVERITY_ICON: Record<ServerNotification["severity"], React.ReactNode> = {
  info: <Info className="size-4" />,
  success: <CheckCircle2 className="size-4" />,
  warning: <AlertTriangle className="size-4" />,
  danger: <Siren className="size-4" />,
}

const SEVERITY_TEXT: Record<ServerNotification["severity"], string> = {
  info: "text-secondary",
  success: "text-emerald-300",
  warning: "text-amber-300",
  danger: "text-rose-300",
}

const SEVERITY_DOT: Record<ServerNotification["severity"], string> = {
  info: "bg-secondary",
  success: "bg-emerald-400",
  warning: "bg-amber-400",
  danger: "bg-rose-400",
}

// The tabs across the top. "sos" and "reminders" group several backend types,
// because "show me the emergencies" is the question people actually ask.
type Tab = "all" | "unread" | "read" | "sos" | "reminders" | "guardian"

const TABS: { value: Tab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" },
  { value: "sos", label: "SOS alerts" },
  { value: "reminders", label: "Journey reminders" },
  { value: "guardian", label: "Guardian alerts" },
]

const SOS_TYPES = new Set(["sos-alert", "sos-resolved"])
const REMINDER_TYPES = new Set(["safety-check", "arrival-reminder", "missed-checkin"])
const GUARDIAN_TYPES = new Set([
  "guardian-alert",
  "journey-started",
  "journey-ended",
  "safe-arrival",
  "missed-checkin",
])

function matchesTab(notification: ServerNotification, tab: Tab): boolean {
  switch (tab) {
    case "unread":
      return notification.status === "unread"
    case "read":
      return notification.status === "read"
    case "sos":
      return SOS_TYPES.has(notification.type)
    case "reminders":
      return REMINDER_TYPES.has(notification.type)
    case "guardian":
      return GUARDIAN_TYPES.has(notification.type)
    default:
      return true
  }
}

export default function NotificationsPage() {
  const navigate = useNavigate()

  // Which session is signed in decides which feed is read. A guardian session
  // takes precedence: on a shared device the guardian portal is the thing they
  // just signed into.
  const guardianMode = isGuardianAuthenticated() && !isAuthenticated()
  const role = guardianMode ? ("guardian" as const) : ("user" as const)

  const [tab, setTab] = useState<Tab>("all")
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState("")

  const {
    data: feed,
    loading,
    error,
    reload,
    setData,
  } = useAsync(
    () =>
      guardianMode
        ? api.getGuardianNotifications({ limit: 100 })
        : api.getUserNotifications({ limit: 100 }),
    { enabled: isAuthenticated() || isGuardianAuthenticated() },
  )

  const notifications = useMemo(() => feed?.notifications ?? [], [feed])

  // ==========================================
  // Live updates
  // ==========================================
  //
  // A notification written by the backend (an SOS, a scheduled check-in)
  // arrives on the socket the instant it is persisted, so an open screen does
  // not sit stale until the next manual refresh.

  useRealtime(role)

  useRealtimeEvent<{
    notification?: ServerNotification
    audience?: "user" | "guardian"
    guardianId?: string | null
  }>(role, RT.NOTIFICATION, (payload) => {
    const incoming = payload?.notification
    if (!incoming) return

    // The room carries the traveller and every guardian, so a row addressed to
    // somebody else is ignored rather than shown to everyone.
    if (incoming.audience !== role) return

    setData((prev) => {
      if (!prev) return prev
      // Guards against a duplicate when the socket beats an in-flight reload.
      if (prev.notifications.some((n) => n._id === incoming._id)) return prev
      return {
        ...prev,
        total: prev.total + 1,
        count: prev.count + 1,
        unreadCount: prev.unreadCount + 1,
        notifications: [incoming, ...prev.notifications],
      }
    })
  })

  // ==========================================
  // Mutations
  // ==========================================
  //
  // Applied optimistically: the row updates immediately and the server is
  // corrected from on failure. Waiting on a round-trip to grey out a dot makes
  // the screen feel broken.

  const patch = useCallback(
    (id: string, changes: Partial<ServerNotification>, unreadDelta: number) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: Math.max(0, prev.unreadCount + unreadDelta),
              notifications: prev.notifications.map((n) =>
                n._id === id ? { ...n, ...changes } : n,
              ),
            }
          : prev,
      )
    },
    [setData],
  )

  const markRead = useCallback(
    async (notification: ServerNotification) => {
      if (notification.status === "read") return

      patch(notification._id, { status: "read", readAt: new Date().toISOString() }, -1)

      try {
        await api.markNotificationRead(notification._id, role)
      } catch {
        // Put it back; the server is the source of truth.
        patch(notification._id, { status: "unread", readAt: null }, 1)
      }
    },
    [patch, role],
  )

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString()

    setData((prev) =>
      prev
        ? {
            ...prev,
            unreadCount: 0,
            notifications: prev.notifications.map((n) =>
              n.status === "read" ? n : { ...n, status: "read", readAt: now },
            ),
          }
        : prev,
    )

    try {
      await api.markAllNotificationsRead(role)
    } catch (err) {
      setActionError(toErrorMessage(err))
      void reload()
    }
  }, [setData, role, reload])

  const remove = useCallback(
    async (notification: ServerNotification) => {
      setBusyId(notification._id)

      setData((prev) =>
        prev
          ? {
              ...prev,
              total: Math.max(0, prev.total - 1),
              count: Math.max(0, prev.count - 1),
              unreadCount: Math.max(
                0,
                prev.unreadCount - (notification.status === "unread" ? 1 : 0),
              ),
              notifications: prev.notifications.filter((n) => n._id !== notification._id),
            }
          : prev,
      )

      try {
        await api.deleteNotification(notification._id, role)
      } catch (err) {
        setActionError(toErrorMessage(err))
        void reload()
      } finally {
        setBusyId(null)
      }
    },
    [setData, role, reload],
  )

  // ==========================================
  // Action buttons
  // ==========================================
  //
  // Each maps to an existing endpoint. "Yes, I'm Safe" deliberately does NOT
  // end the journey — it only records the check-in, so tracking continues.

  const runAction = useCallback(
    async (notification: ServerNotification, action: NotificationAction) => {
      setBusyId(notification._id)
      setActionError("")

      const journeyId = notification.journeyId || notification.data.journeyId || ""

      try {
        switch (action.action) {
          case "confirm-safe":
            if (!journeyId) throw new Error("This reminder isn't linked to a journey.")
            await api.confirmSafetyCheck(journeyId)
            break

          case "confirm-arrival":
            if (!journeyId) throw new Error("This reminder isn't linked to a journey.")
            await api.confirmSafeArrival(journeyId)
            navigate("/safe-arrival")
            return

          case "trigger-sos":
            // Routed to the SOS screen rather than fired from here: raising an
            // emergency from a list row, with no confirmation and no siren, is
            // exactly the accident that must not be possible.
            navigate("/sos")
            return

          case "view-location":
            navigate(guardianMode ? "/guardian/portal" : "/live-tracking")
            return
        }

        await markRead(notification)
      } catch (err) {
        setActionError(toErrorMessage(err))
      } finally {
        setBusyId(null)
      }
    },
    [navigate, guardianMode, markRead],
  )

  // ==========================================
  // Render
  // ==========================================

  const visible = useMemo(
    () => notifications.filter((n) => matchesTab(n, tab)),
    [notifications, tab],
  )

  const counts = useMemo(() => {
    const map = new Map<Tab, number>()
    for (const t of TABS) {
      map.set(t.value, notifications.filter((n) => matchesTab(n, t.value)).length)
    }
    return map
  }, [notifications])

  if (!isAuthenticated() && !isGuardianAuthenticated()) return <PageLoader />

  const unread = feed?.unreadCount ?? 0

  return (
    <AppPage
      title="Notifications"
      subtitle={
        guardianMode
          ? "Alerts about the person you protect."
          : "Every alert SHEild has sent you, across all your devices."
      }
      icon={<Bell className="size-6 text-secondary" />}
    >
      <div className="space-y-4">
        {/* Opt-in for background delivery. Hides itself once granted. */}
        <PushSetup role={role} />

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl glass px-4 py-3">
          <p className="text-sm text-muted-foreground">
            {unread > 0 ? (
              <>
                <span className="font-semibold text-foreground">{unread}</span> unread
                {feed ? ` of ${feed.total}` : ""}
              </>
            ) : (
              "All caught up"
            )}
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void reload()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-input/30 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void markAllRead()}
              disabled={unread === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-secondary/40 bg-secondary/10 px-3 py-1.5 text-xs font-medium text-secondary transition-colors hover:bg-secondary/20 disabled:opacity-40"
            >
              <CheckCheck className="size-3.5" />
              Mark all as read
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {TABS.map((entry) => (
            <button
              key={entry.value}
              type="button"
              onClick={() => setTab(entry.value)}
              aria-pressed={tab === entry.value}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                tab === entry.value
                  ? "border-secondary/60 bg-secondary/15 text-secondary"
                  : "border-border bg-input/25 text-muted-foreground hover:text-foreground",
              )}
            >
              {entry.label}
              {(counts.get(entry.value) ?? 0) > 0 && (
                <span className="rounded-full bg-white/10 px-1.5 text-[0.62rem] font-semibold">
                  {counts.get(entry.value)}
                </span>
              )}
            </button>
          ))}
        </div>

        {actionError && <ErrorState message={actionError} />}

        {/* Feed */}
        {loading && !feed ? (
          <div className="space-y-3">
            <CardSkeleton className="h-24" />
            <CardSkeleton className="h-24" />
            <CardSkeleton className="h-24" />
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<BellOff className="size-5 text-secondary" />}
            title={tab === "all" ? "No notifications yet" : "Nothing in this filter"}
            desc={
              tab === "all"
                ? "SOS alerts, journey reminders and guardian updates will appear here."
                : "Try another filter to see the rest of your alerts."
            }
          />
        ) : (
          <ul className="space-y-3">
            {visible.map((notification) => (
              <NotificationCard
                key={notification._id}
                notification={notification}
                busy={busyId === notification._id}
                onRead={() => void markRead(notification)}
                onDelete={() => void remove(notification)}
                onAction={(action) => void runAction(notification, action)}
              />
            ))}
          </ul>
        )}
      </div>
    </AppPage>
  )
}

// ==========================================
// Row
// ==========================================

function NotificationCard({
  notification,
  busy,
  onRead,
  onDelete,
  onAction,
}: {
  notification: ServerNotification
  busy: boolean
  onRead: () => void
  onDelete: () => void
  onAction: (action: NotificationAction) => void
}) {
  const unread = notification.status === "unread"
  const address = notification.data.address || notification.data.destination

  return (
    <li
      className={cn(
        "rounded-2xl border p-4 transition-colors",
        unread
          ? "border-primary/30 bg-primary/[0.07]"
          : "border-border bg-input/20",
        notification.severity === "danger" && unread && "border-rose-500/40 bg-rose-500/[0.08]",
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 shrink-0", SEVERITY_TEXT[notification.severity])}>
          {SEVERITY_ICON[notification.severity]}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold leading-snug tracking-tight text-foreground">
              {notification.title}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {unread && (
                <span
                  aria-label="Unread"
                  className={cn(
                    "mt-1.5 size-1.5 rounded-full",
                    SEVERITY_DOT[notification.severity],
                  )}
                />
              )}
              <button
                type="button"
                onClick={onDelete}
                disabled={busy}
                aria-label={`Delete: ${notification.title}`}
                className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          </div>

          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {notification.message}
          </p>

          {address && (
            <p className="mt-1.5 inline-flex items-center gap-1 text-[0.7rem] text-muted-foreground">
              <MapPin className="size-3" />
              {address}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.65rem] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-input/30 px-1.5 py-0.5 capitalize">
              {notification.category}
            </span>
            <time dateTime={notification.createdAt}>
              {formatStamp(new Date(notification.createdAt).getTime())}
            </time>
            {unread && (
              <button
                type="button"
                onClick={onRead}
                className="text-secondary transition-colors hover:text-foreground"
              >
                Mark as read
              </button>
            )}
          </div>

          {notification.actions.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {notification.actions.map((action) => (
                <button
                  key={action.action}
                  type="button"
                  onClick={() => onAction(action)}
                  disabled={busy}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-50",
                    action.style === "danger"
                      ? "bg-[linear-gradient(120deg,#EC4899,#A855F7)] text-primary-foreground"
                      : action.style === "primary"
                        ? "border border-secondary/40 bg-secondary/15 text-secondary"
                        : "border border-border bg-input/40 text-foreground",
                  )}
                >
                  {action.action === "trigger-sos" ? (
                    <Siren className="size-3.5" />
                  ) : action.action === "view-location" ? (
                    <MapPin className="size-3.5" />
                  ) : (
                    <CheckCircle2 className="size-3.5" />
                  )}
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

