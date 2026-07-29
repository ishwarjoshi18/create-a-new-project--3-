// SOS countdown and delivery status.
//
// Two pieces of the emergency flow that a safety app has to get right and that
// are easy to get wrong in opposite directions.
//
// The countdown exists because the SOS button is large, red and reachable —
// which is correct, and also means it will be pressed by a bag, a pocket and a
// nervous thumb. A short cancellable window is what keeps that from crying
// wolf to a guardian circle. It is deliberately SHORT: five seconds, skippable
// with one tap, and it ticks the phone once a second so it can be cancelled by
// someone who is not looking at the screen.
//
// The status pipeline exists because "sent" is not one event. Handing the alert
// to the server, the server accepting it, and a human being actually seeing it
// are three different facts, and only the third one means help is coming. Each
// is shown for exactly what it is, and none of them is claimed early.

import { memo, useEffect, useRef, useState } from "react"
import {
  BellRing,
  CheckCircle2,
  Eye,
  MapPin,
  Radio,
  Siren,
  Users,
  X,
} from "lucide-react"

import { pulse } from "@/lib/sos-alarm"
import { cn } from "@/lib/utils"
import { useTranslation } from "@/src/i18n/useTranslation"

// Long enough to catch a pocket press, short enough that a real emergency is
// not made to wait.
export const SOS_COUNTDOWN_SECONDS = 5

const RADIUS = 86
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/**
 * Full-screen countdown before an SOS is raised.
 *
 * `onComplete` fires once, when the countdown reaches zero or is skipped.
 * `onCancel` fires when it is called off. Escape cancels — an emergency screen
 * that traps someone is the last thing anyone needs.
 */
export function SosCountdown({
  seconds = SOS_COUNTDOWN_SECONDS,
  onComplete,
  onCancel,
}: {
  seconds?: number
  onComplete: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [remaining, setRemaining] = useState(seconds)

  // Held in refs so the interval below is armed once and never restarted —
  // re-arming it on every tick makes the countdown drift.
  const completeRef = useRef(onComplete)
  completeRef.current = onComplete
  const firedRef = useRef(false)

  useEffect(() => {
    const id = setInterval(() => {
      setRemaining((left) => {
        const next = left - 1

        if (next <= 0) {
          if (!firedRef.current) {
            firedRef.current = true
            completeRef.current()
          }
          return 0
        }

        // One buzz per second, so the countdown is felt as well as seen.
        pulse(70)
        return next
      })
    }, 1000)

    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onCancel])

  const progress = seconds > 0 ? remaining / seconds : 0
  const offset = CIRCUMFERENCE - progress * CIRCUMFERENCE

  function skip() {
    if (firedRef.current) return
    firedRef.current = true
    onComplete()
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Emergency SOS countdown"
      className="fixed inset-0 z-[190] flex flex-col items-center justify-center bg-[#12060c]/97 p-6 backdrop-blur-md"
    >
      <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-rose-300">
        {t("sos.title")}
      </p>

      <h2 className="mt-2 text-balance text-center text-2xl font-semibold tracking-tight text-white sm:text-3xl">
        {t("sos.countdownTitle")}
      </h2>

      <div className="relative mt-8">
        {/* Expanding rings. Purely decorative, and stopped entirely for anyone
            who has asked for reduced motion. */}
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-ping rounded-full bg-rose-500/20 motion-reduce:animate-none"
        />

        <svg
          width="200"
          height="200"
          viewBox="0 0 200 200"
          className="relative -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="100"
            cy="100"
            r={RADIUS}
            fill="none"
            strokeWidth="10"
            className="stroke-white/10"
          />
          <circle
            cx="100"
            cy="100"
            r={RADIUS}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            stroke="#FB7185"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={offset}
            style={{ transition: "stroke-dashoffset 1s linear" }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            // Announced each second, so a screen-reader user hears the
            // countdown they are being asked to cancel.
            aria-live="assertive"
            className="font-mono text-6xl font-bold tabular-nums text-white"
          >
            {remaining}
          </span>
          <span className="mt-1 text-xs text-white/60">
            {remaining === 1 ? t("sos.seconds") : t("sos.secondsPlural")}
          </span>
        </div>
      </div>

      <p className="mt-7 max-w-xs text-balance text-center text-sm leading-relaxed text-white/70">
        {t("sos.countdownBody")}
      </p>

      <div className="mt-7 flex w-full max-w-xs flex-col gap-3">
        <button
          type="button"
          onClick={onCancel}
          autoFocus
          className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-6 py-4 text-base font-semibold text-white transition-colors hover:bg-white/20"
        >
          <X className="size-5" />
          {t("common.cancel")}
        </button>

        <button
          type="button"
          onClick={skip}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[linear-gradient(120deg,#F43F5E,#EC4899)] px-6 py-4 text-base font-semibold text-white shadow-[0_0_40px_-8px_rgba(244,63,94,0.95)] transition-transform hover:scale-[1.02]"
        >
          <Siren className="size-5" />
          {t("sos.sendNow")}
        </button>
      </div>
    </div>
  )
}

// ==========================================
// Delivery status
// ==========================================

export type SosStage = "idle" | "sending" | "delivered" | "acknowledged"

export type SosStep = {
  id: string
  label: string
  // What this step actually means, so "Delivered" is not mistaken for
  // "somebody has seen it".
  detail: string
  icon: React.ReactNode
  state: "pending" | "active" | "done" | "failed"
}

/**
 * The three facts an SOS produces, in the order they become true.
 *
 * They are deliberately not collapsed. Handing the alert to the server,
 * the server accepting it, and a guardian opening it are separate things, and
 * only the last one means a person knows.
 */
export function buildSosSteps({
  stage,
  locationShared,
  locationError,
  guardianCount,
  acknowledgedBy,
}: {
  stage: SosStage
  locationShared: boolean
  locationError: string
  guardianCount: number
  acknowledgedBy: string | null
}): SosStep[] {
  const sent = stage === "delivered" || stage === "acknowledged"

  return [
    {
      id: "location",
      label: locationShared
        ? "Location shared"
        : locationError
          ? "Location unavailable"
          : "Sharing location…",
      detail: locationShared
        ? "Your latest position was sent before the alert."
        : locationError ||
          "Reading your position so the alert carries where it came from.",
      icon: <MapPin className="size-5" />,
      state: locationShared ? "done" : locationError ? "failed" : "active",
    },
    {
      id: "alert",
      label: sent ? "Alert delivered" : "Sending alert…",
      detail: sent
        ? "The SHEild server has the emergency on record."
        : "Raising the emergency on your journey.",
      icon: sent ? <CheckCircle2 className="size-5" /> : <Radio className="size-5" />,
      state: sent ? "done" : stage === "sending" ? "active" : "pending",
    },
    {
      id: "guardians",
      label: sent
        ? `${guardianCount} guardian${guardianCount === 1 ? "" : "s"} notified`
        : `Notifying ${guardianCount} guardian${guardianCount === 1 ? "" : "s"}`,
      detail:
        guardianCount === 0
          ? "No guardian is linked to this account — nobody will receive this."
          : "Push and in-app alerts have been dispatched to your circle.",
      icon: <Users className="size-5" />,
      state: guardianCount === 0 ? "failed" : sent ? "done" : "pending",
    },
    {
      id: "acknowledged",
      label: acknowledgedBy
        ? `${acknowledgedBy} acknowledged`
        : "Waiting for a guardian to respond",
      detail: acknowledgedBy
        ? "They have your live location open and are following along."
        : "Delivered is not the same as seen. This turns green when someone opens it.",
      icon: acknowledgedBy ? <CheckCircle2 className="size-5" /> : <Eye className="size-5" />,
      state: acknowledgedBy ? "done" : sent ? "active" : "pending",
    },
  ]
}

const STEP_TONE = {
  pending: "border-border bg-input/20 text-muted-foreground",
  active: "border-amber-400/45 bg-amber-400/10 text-amber-200",
  done: "border-emerald-500/45 bg-emerald-500/10 text-emerald-200",
  failed: "border-rose-500/45 bg-rose-500/10 text-rose-200",
} as const

export const SosStatusList = memo(function SosStatusList({
  steps,
  className,
}: {
  steps: SosStep[]
  className?: string
}) {
  return (
    <ol className={cn("space-y-2.5", className)} aria-live="polite">
      {steps.map((step) => (
        <li
          key={step.id}
          className={cn(
            "flex items-start gap-3 rounded-2xl border px-4 py-3 transition-colors duration-500",
            STEP_TONE[step.state],
          )}
        >
          <span
            className={cn(
              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.07]",
              step.state === "active" && "animate-pulse motion-reduce:animate-none",
            )}
          >
            {step.icon}
          </span>

          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold tracking-tight">
              {step.label}
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed opacity-80">
              {step.detail}
            </span>
          </span>
        </li>
      ))}
    </ol>
  )
})

// ==========================================
// Emergency card
// ==========================================

/**
 * The card shown once an SOS is live: how long it has been running, and the
 * two numbers that matter, at a size that can be read and hit while moving.
 */
export function EmergencyCard({
  startedAt,
  location,
  acknowledgedBy,
  className,
}: {
  startedAt: number | null
  location?: string
  acknowledgedBy: string | null
  className?: string
}) {
  const { t } = useTranslation()
  const [elapsed, setElapsed] = useState(() =>
    startedAt ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : 0,
  )

  useEffect(() => {
    if (startedAt == null) return
    const id = setInterval(
      () => setElapsed(Math.max(0, Math.round((Date.now() - startedAt) / 1000))),
      1000,
    )
    return () => clearInterval(id)
  }, [startedAt])

  const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0")
  const seconds = String(elapsed % 60).padStart(2, "0")

  return (
    <section
      className={cn(
        "overflow-hidden rounded-3xl border border-rose-500/45 bg-[linear-gradient(150deg,rgba(244,63,94,0.16),rgba(236,72,153,0.06))] p-6",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <span className="relative flex size-12 shrink-0 items-center justify-center rounded-2xl bg-rose-500/20">
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-pulse-ring rounded-2xl bg-rose-500/30 motion-reduce:animate-none"
          />
          <Siren className="relative size-6 text-rose-200" />
        </span>

        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold tracking-tight text-rose-50 sm:text-2xl">
            {t("sos.emergencyActive")}
          </h2>
          <p className="text-xs text-rose-200/80">
            {acknowledgedBy
              ? t("sos.guardiansWatching", { name: acknowledgedBy })
              : t("sos.guardiansHaveLocation")}
          </p>
        </div>

        {startedAt != null && (
          <div className="shrink-0 text-right">
            <p className="text-[0.6rem] uppercase tracking-wide text-rose-200/70">
              {t("sos.running")}
            </p>
            <p
              className="font-mono text-xl font-semibold tabular-nums text-rose-100"
              aria-label={`Emergency active for ${minutes} minutes ${seconds} seconds`}
            >
              {minutes}:{seconds}
            </p>
          </div>
        )}
      </div>

      {location && (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-black/25 px-3 py-2.5 text-xs leading-relaxed text-rose-100/90">
          <MapPin className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0">
            <span className="block font-medium">{t("sos.lastKnownPosition")}</span>
            {location}
          </span>
        </p>
      )}

      <p className="mt-3 flex items-center gap-1.5 text-[0.68rem] text-rose-200/70">
        <BellRing className="size-3" />
        {t("sos.locationUpdates")}
      </p>
    </section>
  )
}
