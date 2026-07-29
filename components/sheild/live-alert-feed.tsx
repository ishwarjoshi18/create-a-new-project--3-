// Live alert feed.
//
// The running, timestamped record of what happened on a journey, rendered on
// the guardian portal. The toast stack shows an alert for six seconds; this is
// what a guardian scrolls back through when they open the tab ten minutes
// later and need to know what they missed.

import { useEffect, useState } from "react"
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Info,
  Siren,
  WifiOff,
} from "lucide-react"

import { formatStamp } from "@/components/sheild/notification-inbox"
import type { NotificationTone } from "@/lib/notifications"
import { cn } from "@/lib/utils"

export type LiveAlert = {
  id: string
  title: string
  body?: string
  tone: NotificationTone
  at: number
}

const TONE: Record<NotificationTone, { text: string; ring: string; icon: React.ReactNode }> = {
  info: {
    text: "text-secondary",
    ring: "ring-primary/40 bg-primary/15",
    icon: <Info className="size-3.5" />,
  },
  success: {
    text: "text-emerald-300",
    ring: "ring-emerald-500/40 bg-emerald-500/15",
    icon: <CheckCircle2 className="size-3.5" />,
  },
  warning: {
    text: "text-amber-300",
    ring: "ring-amber-400/40 bg-amber-400/15",
    icon: <AlertTriangle className="size-3.5" />,
  },
  danger: {
    text: "text-rose-300",
    ring: "ring-rose-500/50 bg-rose-500/15",
    icon: <Siren className="size-3.5" />,
  },
}

export function LiveAlertFeed({
  alerts,
  connected,
  className,
  emptyHint = "Alerts appear here the moment they happen — journey start, route deviation, GPS or network loss, SOS and safe arrival.",
}: {
  alerts: LiveAlert[]
  connected: boolean
  className?: string
  emptyHint?: string
}) {
  // Relative timestamps ("4 min ago") go stale on a screen that stays open,
  // which is exactly how a guardian uses this page.
  const [, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])

  return (
    <section className={cn("rounded-2xl glass p-5", className)}>
      <header className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <Activity className="size-4 text-secondary" />
          Live alerts
        </h2>
        <ConnectionPill connected={connected} />
      </header>

      {alerts.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-border bg-input/20 p-4 text-xs leading-relaxed text-muted-foreground">
          {emptyHint}
        </p>
      ) : (
        <ol className="mt-4 max-h-80 space-y-3 overflow-y-auto overscroll-contain pr-1">
          {alerts.map((alert) => {
            const tone = TONE[alert.tone]
            return (
              <li key={alert.id} className="flex gap-3">
                <span
                  className={cn(
                    "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ring-1",
                    tone.ring,
                    tone.text,
                  )}
                >
                  {tone.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium leading-snug text-foreground">
                    {alert.title}
                    <time
                      dateTime={new Date(alert.at).toISOString()}
                      className="text-[0.68rem] font-normal text-muted-foreground"
                    >
                      {formatStamp(alert.at)}
                    </time>
                  </p>
                  {alert.body && (
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {alert.body}
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

export function ConnectionPill({ connected }: { connected: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ring-1",
        connected
          ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/40"
          : "bg-amber-400/10 text-amber-300 ring-amber-400/40",
      )}
    >
      {connected ? (
        <>
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400/70" />
            <span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" />
          </span>
          Real-time
        </>
      ) : (
        <>
          <WifiOff className="size-3" />
          Polling
        </>
      )}
    </span>
  )
}
