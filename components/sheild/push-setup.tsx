// Push notification opt-in.
//
// The card that turns "notifications are saved in your account" into "your
// phone rings when the app is closed". Permission is requested from a click,
// never on mount: an unprompted browser dialog is the fastest way to get
// permanently blocked, and a denial cannot be reversed from JavaScript.
//
// Renders nothing once the device is already registered, so it is an
// onboarding prompt rather than permanent furniture.

import { useEffect, useState } from "react"
import { BellRing, BellOff, Check, Loader2 } from "lucide-react"

import {
  getPermission,
  isPushConfigured,
  isPushSupported,
  listenForForegroundMessages,
  registerForPush,
  type PermissionState,
} from "@/lib/push"
import { cn } from "@/lib/utils"

export function PushSetup({
  role = "user",
  className,
}: {
  role?: "user" | "guardian"
  className?: string
}) {
  const [permission, setPermission] = useState<PermissionState>("default")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  const [done, setDone] = useState(false)

  // Read after mount: Notification.permission does not exist during SSR or in
  // a browser without the API, and reading it in a useState initialiser would
  // throw there.
  useEffect(() => {
    setPermission(getPermission())

    // A device that granted permission on a previous visit is already
    // registered with FCM, so only the foreground relay needs re-attaching.
    if (getPermission() === "granted") {
      listenForForegroundMessages()
    }
  }, [])

  async function enable() {
    setBusy(true)
    setNote("")

    const result = await registerForPush(role)

    setPermission(getPermission())
    setBusy(false)

    if (result.ok) {
      setDone(true)
      // A successful registration can still carry a caveat — most commonly
      // that the server has no FCM credentials yet.
      if (result.reason) setNote(result.reason)
      return
    }

    setNote(result.reason)
  }

  // Nothing to offer: either this browser cannot do push at all, or the app
  // was built without the Firebase web-push key.
  if (!isPushSupported() || !isPushConfigured) return null

  // Already on. Not worth a permanent card.
  if (done || permission === "granted") {
    if (!note) return null

    return (
      <div
        className={cn(
          "flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/[0.07] p-4",
          className,
        )}
      >
        <BellRing className="mt-0.5 size-4 shrink-0 text-amber-300" />
        <p className="text-xs leading-relaxed text-muted-foreground">{note}</p>
      </div>
    )
  }

  const blocked = permission === "denied"

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-border bg-input/20 p-4 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
          {blocked ? (
            <BellOff className="size-4 text-amber-300" />
          ) : (
            <BellRing className="size-4 text-secondary" />
          )}
        </span>

        <div className="min-w-0">
          <p className="text-sm font-medium tracking-tight text-foreground">
            {blocked ? "Notifications are blocked" : "Get alerts when the app is closed"}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {note ||
              (blocked
                ? "Re-enable notifications for this site in your browser's settings, then reload."
                : role === "guardian"
                  ? "Turn on push so an SOS reaches you even with SHEild closed."
                  : "Turn on push so safety check-ins and guardian updates reach this device.")}
          </p>
        </div>
      </div>

      {!blocked && (
        <button
          type="button"
          onClick={() => void enable()}
          disabled={busy}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-4 py-2 text-xs font-medium text-primary-foreground shadow-[0_0_24px_-6px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              Enabling
            </>
          ) : (
            <>
              <Check className="size-3.5" />
              Enable notifications
            </>
          )}
        </button>
      )}
    </div>
  )
}
