import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Siren,
  Navigation2,
  Radar,
  Volume2,
  VolumeX,
  Vibrate,
  CheckCircle2,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import {
  EmptyState,
  ErrorState,
  PageLoader,
  CardSkeleton,
} from "@/components/sheild/states"
import {
  EmergencyCard,
  SOS_COUNTDOWN_SECONDS,
  SosCountdown,
  SosStatusList,
  buildSosSteps,
  type SosStage,
} from "@/components/sheild/sos-countdown"
import { api, ApiError, toErrorMessage } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { getCurrentLocation } from "@/lib/geo"
import { useTranslation } from "@/src/i18n/useTranslation"
import {
  RT,
  useRealtime,
  useRealtimeEvent,
  type RealtimeAcknowledgement,
} from "@/lib/realtime"
import {
  canVibrate,
  isSosAlarmRunning,
  startSosAlarm,
  stopSosAlarm,
  subscribeSosAlarm,
} from "@/lib/sos-alarm"
import type { Journey } from "@/lib/types"

export default function SosPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { user, ready } = useRequireAuth()

  // "sending" covers the window between the countdown finishing and the server
  // accepting the alert. "delivered" means the server has it. "acknowledged"
  // means a human has opened it — which is the only one of the three that
  // means help is actually coming, so it is tracked separately.
  const [stage, setStage] = useState<SosStage>("idle")
  const [countingDown, setCountingDown] = useState(false)
  const [locationShared, setLocationShared] = useState(false)
  const [locationError, setLocationError] = useState("")
  const [acknowledgedBy, setAcknowledgedBy] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [resolving, setResolving] = useState(false)

  // Mirrors the alarm module's state so the mute button reflects reality even
  // if the alarm is stopped from elsewhere (a page hide, say).
  const [alarmOn, setAlarmOn] = useState(isSosAlarmRunning)

  useEffect(() => subscribeSosAlarm(setAlarmOn), [])

  // Leaving this screen must silence the siren. The alarm is deliberately not
  // stopped when `done` becomes true: an SOS that is still open should keep
  // making noise until the user says they are safe or mutes it themselves.
  useEffect(() => () => stopSosAlarm(), [])

  const {
    data: journey,
    loading,
    error: loadError,
    reload,
    setData: setJourney,
  } = useAsync<Journey | null>(async () => {
    if (!user) return null
    try {
      const { journey: active } = await api.getCurrentJourney(user.sheildId)
      return active
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  }, { enabled: ready && !!user })

  // An SOS already raised on this journey — from another device, or from a
  // previous visit to this screen — means the alert view, not the trigger.
  useEffect(() => {
    if (journey?.status === "Emergency") {
      setStage((current) => (current === "idle" ? "delivered" : current))
    }
  }, [journey?.status])

  // ==========================================
  // Acknowledgement
  // ==========================================
  //
  // "Delivered" and "seen" are different facts, and only the second one means
  // a person knows. The socket is the only thing that can tell them apart, so
  // this screen joins it for the one event that matters here.

  useRealtime("user", { enabled: ready && !!user })

  useRealtimeEvent<RealtimeAcknowledgement>(
    "user",
    RT.GUARDIAN_ACKNOWLEDGED,
    (payload) => {
      setAcknowledgedBy(payload.name)
      setStage("acknowledged")
    },
  )

  const guardianCount = journey?.guardianIds?.length ?? user?.guardianIds?.length ?? 0

  const steps = useMemo(
    () =>
      buildSosSteps({
        stage,
        locationShared,
        locationError,
        guardianCount,
        acknowledgedBy,
      }),
    [stage, locationShared, locationError, guardianCount, acknowledgedBy],
  )

  const emergencyStartedAt = journey?.emergencyTime
    ? new Date(journey.emergencyTime).getTime()
    : null

  // The button starts a short cancellable window rather than sending
  // immediately. The button is large and reachable by design, which also means
  // it gets pressed by bags and pockets; five seconds is what keeps that from
  // crying wolf to a guardian circle.
  function armSos() {
    if (!journey) return
    setError("")
    setLocationError("")
    setLocationShared(false)
    setCountingDown(true)
  }

  function cancelSos() {
    setCountingDown(false)
    setStage("idle")
  }

  async function sendSos() {
    if (!journey) return

    setCountingDown(false)
    setStage("sending")
    setError("")

    // Started here, synchronously in the same task as the user's tap, because
    // browser autoplay policy only allows audio to begin during a user
    // gesture. Starting it before the network call also means the alarm sounds
    // even if the request is slow or fails outright — the person nearby needs
    // to hear it either way.
    startSosAlarm()

    // Push the freshest position first so guardians see where the alert came
    // from. A location failure must never block the SOS itself.
    try {
      const point = await getCurrentLocation()
      await api.updateLocation({
        journeyId: journey._id,
        currentLocation: point,
      })
      setLocationShared(true)
      setJourney((prev) => (prev ? { ...prev, currentLocation: point } : prev))
    } catch (err) {
      setLocationError(
        `${toErrorMessage(err)} The alert is still being sent with your last known position.`,
      )
    }

    try {
      await api.triggerSos(journey._id)
      setStage("delivered")
      setJourney((prev) =>
        prev ? { ...prev, status: "Emergency", hadEmergency: true } : prev,
      )
    } catch (err) {
      setError(toErrorMessage(err))
      setStage("idle")
    }
  }

  // Resolving an emergency safely is recorded as a confirmed safe arrival.
  async function markSafe() {
    if (!journey) return

    // Confirming safety is one of the two things that ends the alarm.
    stopSosAlarm()

    setResolving(true)
    setError("")
    try {
      await api.confirmSafeArrival(journey._id)
      navigate("/safe-arrival")
    } catch (err) {
      setError(toErrorMessage(err))
      setResolving(false)
    }
  }

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title={t("sos.title")}
      subtitle={t("sos.subtitle")}
      icon={<Siren className="size-6 text-secondary" />}
    >
      {loading && !journey ? (
        <CardSkeleton className="h-80" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={reload} />
      ) : !journey ? (
        // SOS is attached to a journey on the backend; without one there is
        // nothing to raise an alert against.
        <div className="space-y-4">
          <EmptyState
            icon={<Siren className="size-5 text-secondary" />}
            title={t("sos.noJourneyTitle")}
            desc={t("sos.noJourneyDesc")}
          />
          <button
            type="button"
            onClick={() => navigate("/start-journey")}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
          >
            {t("sos.startAJourney")}
          </button>
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="w-full rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            {t("sos.backToDashboard")}
          </button>
        </div>
      ) : stage === "idle" ? (
        <div className="rounded-2xl glass p-8 text-center">
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
            {t("sos.prompt", { seconds: SOS_COUNTDOWN_SECONDS })}
          </p>

          <button
            type="button"
            onClick={armSos}
            className="group relative mx-auto mt-8 flex size-44 items-center justify-center rounded-full bg-[linear-gradient(140deg,#F43F5E,#EC4899)] text-white shadow-[0_0_50px_-8px_rgba(244,63,94,0.9)] transition-transform duration-300 hover:scale-105"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-ping rounded-full bg-rose-500/30 motion-reduce:animate-none"
            />
            <span className="relative flex flex-col items-center gap-2">
              <Siren className="size-10" />
              <span className="text-lg font-semibold tracking-wide">
                {t("sos.sendSos")}
              </span>
            </span>
          </button>

          <p className="mt-6 inline-flex items-center gap-1.5 text-[0.7rem] text-muted-foreground">
            <Vibrate className="size-3" />
            {canVibrate() ? t("sos.vibrateNote") : t("sos.noVibrateNote")}
          </p>

          {guardianCount === 0 && (
            <p className="mt-4 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
              {t("sos.noGuardianWarning")}
            </p>
          )}

          {error && (
            <div className="mt-6 text-left">
              <ErrorState message={error} />
            </div>
          )}
        </div>
      ) : (
        <div className="animate-pop-in space-y-4">
          {/* The emergency card: how long this has been running, where it came
              from, and whether a human has actually seen it. */}
          <EmergencyCard
            startedAt={emergencyStartedAt}
            location={journey.currentLocation?.address}
            acknowledgedBy={acknowledgedBy}
          />

          {/* Delivery pipeline. Each fact shown for exactly what it is —
              "delivered" is never dressed up as "seen". */}
          <SosStatusList steps={steps} />

          {error && <ErrorState message={error} />}

          {/* Alarm control.
              The siren and vibration run until the user acts — never on a
              timer. Muting is offered separately from "I'm safe" because
              there are situations where drawing attention is the danger. */}
          <div className="flex flex-col items-center gap-2 rounded-2xl glass p-5">
            <button
              type="button"
              onClick={() => (alarmOn ? stopSosAlarm() : startSosAlarm())}
              className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition-colors ${
                alarmOn
                  ? "border-rose-400/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                  : "border-border bg-input/30 text-muted-foreground hover:text-foreground"
              }`}
            >
              {alarmOn ? (
                <>
                  <VolumeX className="size-4" />
                  {t("sos.silenceAlarm")}
                </>
              ) : (
                <>
                  <Volume2 className="size-4" />
                  {t("sos.soundAlarm")}
                </>
              )}
            </button>

            <p className="inline-flex items-center gap-1.5 text-center text-[0.7rem] text-muted-foreground">
              {alarmOn ? (
                <>
                  <span className="size-1.5 animate-pulse rounded-full bg-rose-400 motion-reduce:animate-none" />
                  {canVibrate() ? t("sos.sirenVibrationActive") : t("sos.sirenActive")}
                </>
              ) : (
                <>
                  <Vibrate className="size-3" />
                  {t("sos.alarmSilenced")}
                </>
              )}
            </p>
          </div>

          {/* Large targets: these are pressed while moving, often one-handed. */}
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => navigate("/live-tracking")}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-4 text-base font-semibold text-white shadow-[0_0_30px_-8px_rgba(168,85,247,0.9)] transition-transform hover:scale-[1.02]"
            >
              <Radar className="size-5" />
              {t("sos.openLiveTracking")}
            </button>

            <button
              type="button"
              onClick={markSafe}
              disabled={resolving}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/45 bg-emerald-500/10 px-5 py-4 text-base font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:opacity-60"
            >
              {resolving ? (
                <span className="size-5 animate-spin rounded-full border-2 border-emerald-400/40 border-t-emerald-300" />
              ) : (
                <CheckCircle2 className="size-5" />
              )}
              {t("sos.imSafe")}
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border px-5 py-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Navigation2 className="size-4" />
            {t("sos.backToDashboard")}
          </button>
        </div>
      )}

      {countingDown && (
        <SosCountdown onComplete={() => void sendSos()} onCancel={cancelSos} />
      )}
    </AppPage>
  )
}
