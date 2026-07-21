// Phone verification step.
//
// One component for all four auth flows. It owns the SMS lifecycle — send,
// resend cooldown, five-minute expiry, retry — and nothing else. When the code
// is confirmed it hands control back via onVerified, which is where the caller
// performs the existing backend auth call.

import { useCallback, useEffect, useRef, useState } from "react"
import { ShieldCheck, ArrowLeft, Loader2, RotateCw, Smartphone } from "lucide-react"

import {
  OTP_EXPIRY_MS,
  RESEND_COOLDOWN_MS,
  firebaseErrorMessage,
  isFirebaseConfigured,
  maskPhone,
  sendPhoneOtp,
  verifyPhoneOtp,
  type OtpSession,
} from "@/lib/firebase"

const OTP_LENGTH = 6

type Status = "sending" | "ready" | "verifying" | "completing" | "failed"

export type PhoneVerificationProps = {
  // Bare 10 digits, as stored by the backend.
  phone: string
  title?: string
  description?: string
  actionLabel?: string
  // Runs after the code is confirmed. Reject to surface an error here and let
  // the user go back to the form.
  onVerified: () => Promise<void> | void
  onBack: () => void
}

export function PhoneVerification({
  phone,
  title = "Verify your phone",
  description,
  actionLabel = "Verify & continue",
  onVerified,
  onBack,
}: PhoneVerificationProps) {
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""))
  const [status, setStatus] = useState<Status>("sending")
  const [error, setError] = useState("")
  const [now, setNow] = useState(() => Date.now())

  const sessionRef = useRef<OtpSession | null>(null)
  const inputsRef = useRef<(HTMLInputElement | null)[]>([])
  // StrictMode double-invokes effects; without this the first render sends two
  // SMS messages and burns quota.
  const sentOnceRef = useRef(false)

  const code = digits.join("")

  // ==========================================
  // Sending
  // ==========================================

  const send = useCallback(async () => {
    setStatus("sending")
    setError("")
    setDigits(Array(OTP_LENGTH).fill(""))

    try {
      sessionRef.current = await sendPhoneOtp(phone)
      setNow(Date.now())
      setStatus("ready")
      // Focus the first box so the code can be typed immediately.
      setTimeout(() => inputsRef.current[0]?.focus(), 60)
    } catch (err) {
      sessionRef.current = null
      setError(firebaseErrorMessage(err))
      setStatus("failed")
    }
  }, [phone])

  useEffect(() => {
    if (sentOnceRef.current) return
    sentOnceRef.current = true
    void send()
  }, [send])

  // Drives the resend cooldown and the expiry countdown.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const sentAt = sessionRef.current?.sentAt ?? 0
  const elapsed = sentAt ? now - sentAt : 0
  const canResend = !sentAt || elapsed >= RESEND_COOLDOWN_MS
  const resendIn = Math.max(0, Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000))
  const expired = !!sentAt && elapsed > OTP_EXPIRY_MS
  const expiresIn = Math.max(0, Math.ceil((OTP_EXPIRY_MS - elapsed) / 1000))

  // ==========================================
  // Entry
  // ==========================================

  function setDigit(index: number, raw: string) {
    const value = raw.replace(/\D/g, "")
    if (!value) {
      setDigits((prev) => prev.map((d, i) => (i === index ? "" : d)))
      return
    }

    setDigits((prev) => {
      const next = [...prev]
      // Pasting the whole code into any box fills the row.
      if (value.length > 1) {
        value
          .slice(0, OTP_LENGTH - index)
          .split("")
          .forEach((char, offset) => {
            next[index + offset] = char
          })
      } else {
        next[index] = value
      }
      return next
    })

    if (error) setError("")

    const advance = Math.min(index + value.length, OTP_LENGTH - 1)
    setTimeout(() => inputsRef.current[advance]?.focus(), 0)
  }

  function onKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus()
    }
    if (event.key === "ArrowLeft" && index > 0) inputsRef.current[index - 1]?.focus()
    if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      inputsRef.current[index + 1]?.focus()
    }
  }

  // ==========================================
  // Verify
  // ==========================================

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()

    const session = sessionRef.current
    if (!session || code.length !== OTP_LENGTH) return

    setStatus("verifying")
    setError("")

    try {
      await verifyPhoneOtp(session, code)
    } catch (err) {
      setError(firebaseErrorMessage(err))
      setStatus("ready")
      setDigits(Array(OTP_LENGTH).fill(""))
      setTimeout(() => inputsRef.current[0]?.focus(), 60)
      return
    }

    // Phone proven. Everything after this point is the existing backend flow.
    setStatus("completing")
    try {
      await onVerified()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.")
      setStatus("failed")
    }
  }

  if (!isFirebaseConfigured) {
    return (
      <div className="text-center">
        <p className="text-sm text-destructive" role="alert">
          Phone verification isn&apos;t configured. Set the VITE_FIREBASE_*
          variables in your .env and reload.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-secondary hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Back
        </button>
      </div>
    )
  }

  const busy = status === "sending" || status === "verifying" || status === "completing"

  return (
    <div className="text-center">
      <div className="relative mx-auto flex size-16 items-center justify-center">
        {status !== "failed" && (
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/30"
          />
        )}
        <span className="flex size-16 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
          {status === "completing" ? (
            <ShieldCheck className="size-8 text-secondary" />
          ) : (
            <Smartphone className="size-8 text-secondary" />
          )}
        </span>
      </div>

      <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
        {title}
      </h1>
      <p className="mx-auto mt-2 max-w-sm text-pretty text-sm leading-relaxed text-muted-foreground">
        {description ?? (
          <>
            We sent a 6-digit code by SMS to{" "}
            <span className="font-medium text-foreground">{maskPhone(phone)}</span>.
          </>
        )}
      </p>

      {status === "sending" && (
        <p className="mt-5 inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-secondary" />
          Sending your code…
        </p>
      )}

      {status !== "sending" && (
        <form onSubmit={handleSubmit}>
          <div
            className={`mt-7 flex justify-center gap-2 sm:gap-3 ${
              error ? "animate-shake" : ""
            }`}
          >
            {digits.map((digit, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputsRef.current[i] = el
                }}
                type="text"
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                maxLength={OTP_LENGTH}
                value={digit}
                disabled={busy || expired || status === "failed"}
                onChange={(e) => setDigit(i, e.target.value)}
                onKeyDown={(e) => onKeyDown(i, e)}
                aria-label={`Digit ${i + 1}`}
                className={`size-12 rounded-xl border bg-white/[0.03] text-center text-lg font-semibold text-foreground outline-none transition-all disabled:opacity-50 sm:size-14 sm:text-xl ${
                  error
                    ? "border-destructive/70"
                    : digit
                      ? "border-primary/70 bg-primary/10 shadow-[0_0_18px_-6px_rgba(168,85,247,0.9)]"
                      : "border-input focus:border-primary/60 focus:bg-primary/5"
                }`}
              />
            ))}
          </div>

          {error && (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          {expired && !error && (
            <p className="mt-4 text-sm text-amber-300" role="alert">
              This code has expired. Request a new one.
            </p>
          )}

          {!error && !expired && status === "ready" && (
            <p className="mt-4 text-xs text-muted-foreground">
              Code expires in {formatSeconds(expiresIn)}
            </p>
          )}

          <button
            type="submit"
            disabled={code.length !== OTP_LENGTH || busy || expired}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {status === "verifying" ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Verifying
              </>
            ) : status === "completing" ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Signing you in
              </>
            ) : (
              actionLabel
            )}
          </button>
        </form>
      )}

      <div className="mt-5 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => void send()}
          disabled={(!canResend && !expired) || busy}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:text-muted-foreground"
        >
          <RotateCw className="size-3.5" />
          {canResend || expired
            ? "Resend code"
            : `Resend code in ${resendIn}s`}
        </button>

        <button
          type="button"
          onClick={onBack}
          disabled={status === "verifying" || status === "completing"}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          <ArrowLeft className="size-3.5" />
          Use a different number
        </button>
      </div>
    </div>
  )
}

function formatSeconds(total: number) {
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}
