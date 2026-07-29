// Admin: Moderation Dashboard (Module 3) + Admin Analytics (Module 7).
//
// Lazy-loaded as a route, so none of it reaches a normal user's bundle. The
// nav entry is also hidden unless the account actually holds privilege, which
// is a courtesy rather than a control — every endpoint behind this page
// re-checks against the database on each request.
//
// Two things are deliberate in the moderation UI:
//
//   Destructive actions demand a written reason before the button enables.
//   The backend enforces it too, but asking in the UI is what makes the audit
//   log actually useful rather than full of empty strings.
//
//   Delete asks for explicit confirmation and says what it destroys. It is the
//   only irreversible action here.

import { lazy, Suspense, useCallback, useMemo, useState } from "react"
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Gavel,
  History,
  Loader2,
  RefreshCw,
  Shield,
  ShieldAlert,
  Siren,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react"

import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { Particles } from "@/components/sheild/particles"
import {
  CardSkeleton,
  EmptyState,
  ErrorState,
  PageLoader,
  Spinner,
} from "@/components/sheild/states"
import { api, toErrorMessage } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { incidentAge, incidentCategory } from "@/lib/incidents"
import { cn } from "@/lib/utils"
import type {
  Incident,
  ModerationAction,
  ModerationStatus,
  TimelineSeverity,
} from "@/lib/types"

// The gallery a moderator needs to judge a report. Only fetched when the queue
// actually contains media.
const MediaViewer = lazy(() =>
  import("@/components/sheild/media-viewer").then((m) => ({ default: m.MediaViewer })),
)

const TABS: { value: ModerationStatus; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
  { value: "resolved", label: "Resolved" },
  { value: "duplicate", label: "Duplicate" },
  { value: "spam", label: "Spam" },
]

const TONE: Record<TimelineSeverity, string> = {
  info: "border-secondary/40 bg-secondary/10 text-secondary",
  success: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  warning: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  danger: "border-rose-500/50 bg-rose-500/12 text-rose-300",
}

const STATUS_TONE: Record<ModerationStatus, TimelineSeverity> = {
  pending: "info",
  verified: "success",
  rejected: "danger",
  resolved: "success",
  duplicate: "warning",
  spam: "danger",
}

// Actions the backend rejects without a written justification.
const REASON_REQUIRED: ModerationAction[] = [
  "reject",
  "mark-spam",
  "mark-duplicate",
  "hide",
  "delete",
]

export default function AdminPage() {
  const { ready } = useRequireAuth()

  const [view, setView] = useState<"queue" | "analytics" | "log">("queue")
  const [tab, setTab] = useState<ModerationStatus>("pending")

  // The privilege probe. /api/admin/meta 403s for a non-admin, which is how
  // this page decides whether to render at all.
  const meta = useAsync(() => api.getAdminMeta(), { enabled: ready })

  const forbidden =
    meta.error !== null &&
    typeof meta.error === "string" &&
    /moderation access|don't have/i.test(meta.error)

  if (!ready) return <PageLoader />

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.3),transparent_60%)] blur-3xl" />
      </div>
      <Particles count={10} />

      <Sidebar />

      <main
        id="main"
        tabIndex={-1}
        className={`px-4 pb-14 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}
      >
        <div className="mx-auto max-w-6xl">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
                <Gavel className="size-5 text-secondary" />
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Moderation
                </h1>
                <p className="text-sm text-muted-foreground">
                  {meta.data
                    ? `Signed in as ${meta.data.admin.name || "moderator"}`
                    : "Review and act on community reports."}
                </p>
              </div>
            </div>

            {meta.data && (
              <div
                role="tablist"
                aria-label="Admin section"
                className="flex gap-1 rounded-full glass p-1"
              >
                {([
                  { value: "queue", label: "Queue" },
                  { value: "analytics", label: "Analytics" },
                  { value: "log", label: "Audit log" },
                ] as const).map((entry) => (
                  <button
                    key={entry.value}
                    role="tab"
                    aria-selected={view === entry.value}
                    type="button"
                    onClick={() => setView(entry.value)}
                    className={cn(
                      "rounded-full px-4 py-1.5 text-xs font-semibold transition-all duration-300",
                      view === entry.value
                        ? "bg-[linear-gradient(120deg,#A855F7,#EC4899)] text-white shadow-[0_0_20px_-8px_rgba(168,85,247,0.95)]"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            )}
          </header>

          {meta.loading && !meta.data ? (
            <div className="mt-6 space-y-4">
              <CardSkeleton className="h-24" />
              <CardSkeleton className="h-64" />
            </div>
          ) : forbidden ? (
            <div className="mt-8">
              <EmptyState
                icon={<Shield className="size-5 text-secondary" />}
                title="You don't have moderation access"
                desc="This area is limited to accounts with moderation privilege. If you believe you should have access, ask an administrator to grant it."
              />
            </div>
          ) : meta.error ? (
            <div className="mt-6">
              <ErrorState message={meta.error} onRetry={meta.reload} />
            </div>
          ) : (
            <div className="mt-6">
              {view === "queue" && <ModerationQueue tab={tab} onTab={setTab} />}
              {view === "analytics" && <AdminAnalyticsPanel />}
              {view === "log" && <AuditLog />}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

// ==========================================
// Moderation queue
// ==========================================

function ModerationQueue({
  tab,
  onTab,
}: {
  tab: ModerationStatus
  onTab: (next: ModerationStatus) => void
}) {
  const [acting, setActing] = useState<string | null>(null)
  const [actionError, setActionError] = useState("")
  const [confirmDelete, setConfirmDelete] = useState<Incident | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})

  const { data, loading, error, reload, setData } = useAsync(
    () => api.getModerationQueue({ status: tab, limit: 50 }),
    { enabled: true },
  )

  // Refetch when the tab changes. useAsync keys off the loader identity, which
  // is stable here, so the reload is explicit.
  const [lastTab, setLastTab] = useState(tab)
  if (lastTab !== tab) {
    setLastTab(tab)
    void reload()
  }

  const act = useCallback(
    async (incident: Incident, action: ModerationAction) => {
      const reason = reasons[incident._id] ?? ""

      if (REASON_REQUIRED.includes(action) && !reason.trim()) {
        setActionError("A reason is required for this action — it goes in the audit log.")
        return
      }

      setActing(incident._id)
      setActionError("")

      try {
        await api.moderateIncident(incident._id, { action, reason: reason.trim() })

        // Removed from the current tab: its status has changed, so it belongs
        // in a different one.
        setData((prev) =>
          prev
            ? {
                ...prev,
                total: Math.max(0, prev.total - 1),
                incidents: prev.incidents.filter((i) => i._id !== incident._id),
              }
            : prev,
        )

        setReasons((prev) => {
          const next = { ...prev }
          delete next[incident._id]
          return next
        })
      } catch (err) {
        setActionError(toErrorMessage(err))
      } finally {
        setActing(null)
        setConfirmDelete(null)
      }
    },
    [reasons, setData],
  )

  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((entry) => (
          <button
            key={entry.value}
            type="button"
            onClick={() => onTab(entry.value)}
            aria-pressed={tab === entry.value}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              tab === entry.value
                ? "border-secondary/60 bg-secondary/15 text-secondary"
                : "border-border bg-input/25 text-muted-foreground hover:text-foreground",
            )}
          >
            {entry.label}
            {(data?.counts?.[entry.value] ?? 0) > 0 && (
              <span className="rounded-full bg-white/10 px-1.5 text-[0.62rem] font-semibold">
                {data?.counts[entry.value]}
              </span>
            )}
          </button>
        ))}

        <button
          type="button"
          onClick={() => void reload()}
          disabled={loading}
          className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-input/25 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          Refresh
        </button>
      </div>

      {actionError && <ErrorState message={actionError} />}

      {loading && !data ? (
        <div className="space-y-3">
          <CardSkeleton className="h-48" />
          <CardSkeleton className="h-48" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data?.incidents.length ? (
        <EmptyState
          icon={<CheckCircle2 className="size-5 text-secondary" />}
          title={tab === "pending" ? "Nothing waiting for review" : `No ${tab} reports`}
          desc={
            tab === "pending"
              ? "New community reports appear here for review."
              : "Reports move here once they've been actioned."
          }
        />
      ) : (
        <ul className="space-y-3">
          {data.incidents.map((incident) => (
            <QueueRow
              key={incident._id}
              incident={incident}
              busy={acting === incident._id}
              reason={reasons[incident._id] ?? ""}
              onReason={(value) =>
                setReasons((prev) => ({ ...prev, [incident._id]: value }))
              }
              onAction={(action) =>
                action === "delete"
                  ? setConfirmDelete(incident)
                  : void act(incident, action)
              }
            />
          ))}
        </ul>
      )}

      {confirmDelete && (
        <ConfirmDelete
          incident={confirmDelete}
          reason={reasons[confirmDelete._id] ?? ""}
          busy={acting === confirmDelete._id}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void act(confirmDelete, "delete")}
        />
      )}
    </div>
  )
}

function QueueRow({
  incident,
  busy,
  reason,
  onReason,
  onAction,
}: {
  incident: Incident
  busy: boolean
  reason: string
  onReason: (value: string) => void
  onAction: (action: ModerationAction) => void
}) {
  const category = incidentCategory(incident.category)
  const tone = STATUS_TONE[incident.moderationStatus]

  const needsReason = !reason.trim()

  return (
    <li className="rounded-2xl border border-border bg-input/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full ring-2 ring-white/20"
              style={{ background: category.color }}
            />
            <span className="text-sm font-semibold tracking-tight">{category.label}</span>
            <span
              className={cn(
                "rounded-full border px-1.5 py-0.5 text-[0.6rem] font-medium",
                TONE[tone],
              )}
            >
              {incident.moderationStatus}
            </span>
            {incident.anonymous && (
              <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[0.6rem] text-muted-foreground">
                Anonymous
              </span>
            )}
            {incident.hidden && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 px-1.5 py-0.5 text-[0.6rem] text-amber-300">
                <EyeOff className="size-2.5" />
                Hidden
              </span>
            )}
          </p>

          {incident.description && (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {incident.description}
            </p>
          )}

          <p className="mt-1.5 text-[0.68rem] text-muted-foreground">
            {incidentAge(incident.occurredAt)}
            {incident.location.address && ` · ${incident.location.address}`}
            {" · "}
            {incident.confirmations} confirmed / {incident.disputes} disputed
            {incident.commentCount > 0 && ` · ${incident.commentCount} comments`}
          </p>
        </div>
      </div>

      {incident.media.length > 0 && (
        <Suspense
          fallback={
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <Spinner className="size-3.5" />
              Loading media…
            </div>
          }
        >
          <MediaViewer media={incident.media} className="mt-3" />
        </Suspense>
      )}

      {/* Reason. Required for every destructive action, and the audit log is
          the reason why — an empty justification makes the trail useless. */}
      <input
        type="text"
        value={reason}
        onChange={(e) => onReason(e.target.value)}
        placeholder="Reason (required to reject, hide, mark or delete)"
        className="mt-3 w-full rounded-xl border border-input bg-white/[0.03] px-3 py-2 text-xs outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/60"
      />

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <ActionButton
          label="Approve"
          icon={<CheckCircle2 className="size-3.5" />}
          tone="success"
          busy={busy}
          onClick={() => onAction("approve")}
        />
        <ActionButton
          label="Resolve"
          icon={<Check className="size-3.5" />}
          tone="success"
          busy={busy}
          onClick={() => onAction("resolve")}
        />
        <ActionButton
          label="Reject"
          icon={<X className="size-3.5" />}
          tone="danger"
          busy={busy}
          disabled={needsReason}
          onClick={() => onAction("reject")}
        />
        <ActionButton
          label="Duplicate"
          icon={<Copy className="size-3.5" />}
          tone="warning"
          busy={busy}
          disabled={needsReason}
          onClick={() => onAction("mark-duplicate")}
        />
        <ActionButton
          label="Spam"
          icon={<AlertTriangle className="size-3.5" />}
          tone="danger"
          busy={busy}
          disabled={needsReason}
          onClick={() => onAction("mark-spam")}
        />
        {incident.hidden ? (
          <ActionButton
            label="Restore"
            icon={<Eye className="size-3.5" />}
            tone="info"
            busy={busy}
            onClick={() => onAction("restore")}
          />
        ) : (
          <ActionButton
            label="Hide"
            icon={<EyeOff className="size-3.5" />}
            tone="warning"
            busy={busy}
            disabled={needsReason}
            onClick={() => onAction("hide")}
          />
        )}
        <ActionButton
          label="Delete"
          icon={<Trash2 className="size-3.5" />}
          tone="danger"
          busy={busy}
          disabled={needsReason}
          onClick={() => onAction("delete")}
        />
      </div>
    </li>
  )
}

function ActionButton({
  label,
  icon,
  tone,
  busy,
  disabled,
  onClick,
}: {
  label: string
  icon: React.ReactNode
  tone: TimelineSeverity
  busy: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      title={disabled ? "A reason is required for this action" : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[0.68rem] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35",
        TONE[tone],
      )}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : icon}
      {label}
    </button>
  )
}

function ConfirmDelete({
  incident,
  reason,
  busy,
  onCancel,
  onConfirm,
}: {
  incident: Incident
  reason: string
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm deletion"
      className="fixed inset-0 z-[160] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md animate-pop-in rounded-2xl border border-rose-500/40 bg-[#0d1230]/98 p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-rose-200">
          <Trash2 className="size-4" />
          Delete this report?
        </h2>

        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
          This permanently removes the report and any uploaded photos or
          recordings. It cannot be undone.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          An audit entry is written recording who deleted it and why. Consider{" "}
          <span className="font-medium text-foreground">Reject</span> or{" "}
          <span className="font-medium text-foreground">Hide</span> instead —
          both are reversible.
        </p>

        {/* Which report. The dialog received the incident but never showed it,
            so a moderator confirming a permanent deletion was doing it against
            an unnamed record — on the one action here that cannot be undone. */}
        <div className="mt-3 rounded-xl border border-border bg-input/25 p-3">
          <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
            Report being deleted
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full ring-1 ring-white/25"
              style={{ background: incidentCategory(incident.category).color }}
            />
            {incidentCategory(incident.category).label}
            <span className="font-normal text-muted-foreground">
              · {incidentAge(incident.occurredAt)}
            </span>
          </p>
          {incident.location.address && (
            <p className="mt-0.5 line-clamp-1 text-[0.68rem] text-muted-foreground">
              {incident.location.address}
            </p>
          )}
          {incident.description && (
            <p className="mt-1 line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground">
              &ldquo;{incident.description}&rdquo;
            </p>
          )}
        </div>

        <div className="mt-2.5 rounded-xl border border-border bg-input/25 p-3">
          <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
            Reason for the audit log
          </p>
          <p className="mt-1 text-xs text-foreground">{reason || "—"}</p>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            Delete permanently
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-border bg-input/30 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ==========================================
// Analytics (Module 7)
// ==========================================

function AdminAnalyticsPanel() {
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily")

  const { data, loading, error, reload } = useAsync(
    () => api.getAdminAnalytics({ granularity, days: granularity === "daily" ? 30 : 180 })
      .then((r) => r.analytics),
    { enabled: true },
  )

  const [lastG, setLastG] = useState(granularity)
  if (lastG !== granularity) {
    setLastG(granularity)
    void reload()
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <CardSkeleton key={i} className="h-24" />
          ))}
        </div>
        <CardSkeleton className="h-64" />
      </div>
    )
  }

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data) return null

  const { overview, charts, breakdowns } = data

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card icon={<ShieldAlert className="size-4 text-secondary" />} label="Reports today" value={String(overview.reportsToday)} />
        <Card icon={<CheckCircle2 className="size-4 text-emerald-300" />} label="Reports verified" value={String(overview.reportsVerified)} />
        <Card icon={<Clock className="size-4 text-amber-300" />} label="Pending review" value={String(overview.reportsPending)} danger={overview.reportsPending > 20} />
        <Card icon={<Siren className="size-4 text-rose-300" />} label="SOS today" value={String(overview.sosToday)} danger={overview.sosToday > 0} />
        <Card
          icon={<TrendingUp className="size-4 text-secondary" />}
          label="Avg SOS response"
          // null when no SOS in the window was ever acknowledged. Showing "0"
          // would read as instant response, which is the opposite of the truth.
          value={
            overview.averageResponseSeconds != null
              ? formatSeconds(overview.averageResponseSeconds)
              : "No data"
          }
          note={
            overview.unacknowledgedSos > 0
              ? `${overview.unacknowledgedSos} unacknowledged`
              : overview.respondedIncidents > 0
                ? `from ${overview.respondedIncidents} responses`
                : undefined
          }
        />
        <Card icon={<History className="size-4 text-secondary" />} label="Open journeys" value={String(overview.openJourneys)} />
        <Card icon={<Users className="size-4 text-secondary" />} label="Active users" value={String(overview.activeUsers)} note={`last ${overview.activeWindowDays} days`} />
        <Card icon={<Shield className="size-4 text-secondary" />} label="Guardians" value={String(overview.totalGuardians)} note={`${overview.totalUsers} users`} />
      </section>

      {/* Charts */}
      <section className="rounded-2xl glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            <BarChart3 className="size-4 text-secondary" />
            Activity
          </h3>

          <div className="flex gap-1 rounded-full bg-input/40 p-1">
            {(["daily", "weekly", "monthly"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={cn(
                  "rounded-full px-3 py-1 text-[0.68rem] font-medium capitalize transition-colors",
                  granularity === g
                    ? "bg-secondary/20 text-secondary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <Series label="Reports" points={charts.reports} color="#A855F7" />
        <Series label="Verified" points={charts.verified} color="#34D399" />
        <Series label="SOS" points={charts.sos} color="#F43F5E" />
        <Series label="Journeys" points={charts.journeys} color="#38BDF8" />
      </section>

      {/* Breakdowns */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl glass p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Reports by category
          </h3>
          {breakdowns.byCategory.length ? (
            <ul className="mt-3 space-y-2">
              {breakdowns.byCategory.map((row) => {
                const category = incidentCategory(row.category)
                const max = Math.max(...breakdowns.byCategory.map((r) => r.count), 1)
                return (
                  <li key={row.category} className="flex items-center gap-3">
                    <span className="w-32 shrink-0 truncate text-xs text-foreground">
                      {category.label}
                    </span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${(row.count / max) * 100}%`,
                          background: category.color,
                        }}
                      />
                    </span>
                    <span className="w-8 shrink-0 text-right text-xs font-semibold">
                      {row.count}
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No reports in this period.</p>
          )}
        </div>

        <div className="rounded-2xl glass p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Guardian activity
          </h3>
          <div className="mt-3 grid grid-cols-3 gap-4">
            <Mini label="Connected" value={breakdowns.guardianActivity.connected} />
            <Mini label="Viewed" value={breakdowns.guardianActivity.viewed} />
            <Mini label="Acknowledged" value={breakdowns.guardianActivity.acknowledged} />
          </div>

          <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Moderation backlog
          </h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(breakdowns.byModerationStatus).map(([status, count]) => (
              <span
                key={status}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[0.68rem] font-medium capitalize",
                  TONE[STATUS_TONE[status as ModerationStatus] ?? "info"],
                )}
              >
                {status} · {count}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

// Plain SVG-free bar row — see safety-analytics-panel.tsx for why no chart
// library is used.
function Series({
  label,
  points,
  color,
}: {
  label: string
  points: { bucket: string; count: number }[]
  color: string
}) {
  const max = useMemo(() => Math.max(1, ...points.map((p) => p.count)), [points])
  const total = useMemo(() => points.reduce((sum, p) => sum + p.count, 0), [points])

  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-medium text-foreground">{label}</p>
        <p className="text-[0.68rem] text-muted-foreground">{total} total</p>
      </div>

      {points.length === 0 ? (
        <p className="mt-1.5 text-[0.68rem] text-muted-foreground">
          No activity in this period.
        </p>
      ) : (
        <div className="mt-1.5 flex h-12 items-end gap-[2px]">
          {points.map((point) => (
            <div
              key={point.bucket}
              title={`${point.bucket}: ${point.count}`}
              className="flex-1 rounded-t-sm transition-opacity hover:opacity-80"
              style={{
                height: `${Math.max(4, (point.count / max) * 100)}%`,
                background: color,
                opacity: point.count ? 1 : 0.15,
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ==========================================
// Audit log
// ==========================================

function AuditLog() {
  const { data, loading, error, reload } = useAsync(
    () => api.getModerationLog(100),
    { enabled: true },
  )

  if (loading && !data) return <CardSkeleton className="h-64" />
  if (error) return <ErrorState message={error} onRetry={reload} />

  if (!data?.log.length) {
    return (
      <EmptyState
        icon={<History className="size-5 text-secondary" />}
        title="No moderation actions yet"
        desc="Every approve, reject, hide and delete is recorded here permanently."
      />
    )
  }

  return (
    <ul className="space-y-2">
      {data.log.map((entry) => (
        <li
          key={entry._id}
          className="rounded-xl border border-border bg-input/20 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold capitalize tracking-tight">
              {entry.action.replace("-", " ")}
              {entry.fromStatus && entry.toStatus && (
                <span className="ml-2 font-normal text-muted-foreground">
                  {entry.fromStatus} → {entry.toStatus}
                </span>
              )}
            </p>
            <time className="text-[0.65rem] text-muted-foreground">
              {new Date(entry.createdAt).toLocaleString()}
            </time>
          </div>

          <p className="mt-1 text-[0.68rem] text-muted-foreground">
            by {entry.moderatorName || "unknown"}
            {entry.incidentSnapshot?.category && ` · ${entry.incidentSnapshot.category}`}
            {entry.incidentSnapshot?.address && ` · ${entry.incidentSnapshot.address}`}
          </p>

          {entry.reason && (
            <p className="mt-1.5 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs italic text-foreground">
              &ldquo;{entry.reason}&rdquo;
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

// ==========================================
// Primitives
// ==========================================

function Card({
  icon,
  label,
  value,
  note,
  danger,
}: {
  icon: React.ReactNode
  label: string
  value: string
  note?: string
  danger?: boolean
}) {
  return (
    <div className={cn("rounded-2xl glass p-4", danger && "ring-1 ring-rose-500/30")}>
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
        {icon}
      </span>
      <p className="mt-2.5 truncate text-xl font-semibold tracking-tight" title={value}>
        {value}
      </p>
      <p className="text-[0.7rem] text-muted-foreground">{label}</p>
      {note && (
        <p className="mt-0.5 truncate text-[0.62rem] text-muted-foreground/70">{note}</p>
      )}
    </div>
  )
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-xl font-semibold tracking-tight">{value}</p>
      <p className="text-[0.7rem] text-muted-foreground">{label}</p>
    </div>
  )
}

function formatSeconds(total: number): string {
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ${total % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
