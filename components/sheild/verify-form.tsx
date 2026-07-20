import { useNavigate, useSearchParams } from "react-router-dom"
import { useEffect, useRef, useState } from "react"
import { ShieldCheck, Loader2, RotateCw } from "lucide-react"
import { AuthShell } from "./auth-shell"
import {
  getActiveCode,
  getPending,
  sendOtp,
  verifyOtp,
  type PendingAuth,
} from "@/lib/otp"

const OTP_LENGTH = 6
const RESEND_SECONDS = 30

export function VerifyForm() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [pending, setPending] = useState<PendingAuth | null>(null)
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""))
  const [status, setStatus] = useState<"idle" | "verifying" | "error" | "success">(
    "idle",
  )
  const [seconds, setSeconds] = useState(RESEND_SECONDS)
  const [demoCode, setDemoCode] = useState<string | null>(null)

  const inputsRef = useRef<Array<HTMLInputElement | null>>([])

  // Load pending auth + the demo code on mount.
  useEffect(() => {
    const p = getPending()
    if (!p) {
      navigate("/login", { replace: true })
      return
    }
    setPending(p)
    setDemoCode(searchParams.get("demo") ?? getActiveCode())
    inputsRef.current[0]?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Countdown timer for resend.
  useEffect(() => {
    if (seconds <= 0) return
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [seconds])

  const code = digits.join("")

  function handleChange(index: number, value: string) {
    const clean = value.replace(/\D/g, "")
    if (!clean) {
      setDigits((d) => {
        const next = [...d]
        next[index] = ""
        return next
      })
      return
    }
    // Support pasting / multi-char entry.
    const chars = clean.split("")
    setDigits((d) => {
      const next = [...d]
      let i = index
      for (const ch of chars) {
        if (i >= OTP_LENGTH) break
        next[i] = ch
        i++
      }
      return next
    })
    const nextIndex = Math.min(index + chars.length, OTP_LENGTH - 1)
    inputsRef.current[nextIndex]?.focus()
    if (status === "error") setStatus("idle")
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus()
    }
    if (e.key === "ArrowLeft" && index > 0) inputsRef.current[index - 1]?.focus()
    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1)
      inputsRef.current[index + 1]?.focus()
  }

  function handleVerify(e?: React.FormEvent) {
    e?.preventDefault()
    if (code.length !== OTP_LENGTH || status === "verifying") return
    setStatus("verifying")
    setTimeout(() => {
      if (verifyOtp(code)) {
        setStatus("success")
        setTimeout(() => navigate("/dashboard"), 1400)
      } else {
        setStatus("error")
        setDigits(Array(OTP_LENGTH).fill(""))
        inputsRef.current[0]?.focus()
      }
    }, 800)
  }

  function handleResend() {
    if (seconds > 0 || !pending) return
    const newCode = sendOtp(pending)
    setDemoCode(newCode)
    setDigits(Array(OTP_LENGTH).fill(""))
    setStatus("idle")
    setSeconds(RESEND_SECONDS)
    inputsRef.current[0]?.focus()
  }

  const maskedContact = pending ? maskContact(pending) : ""

  return (
    <AuthShell badge="Secure verification">
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 text-center shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        {/* Soft glow behind the shield */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 left-1/2 size-40 -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.45),transparent_65%)] blur-2xl"
        />

        {status === "success" ? (
          <SuccessState mode={pending?.mode ?? "login"} />
        ) : (
          <>
            <div className="relative mx-auto flex size-16 items-center justify-center">
              <span className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/30" />
              <span className="flex size-16 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
                <ShieldCheck className="size-8 text-secondary" />
              </span>
            </div>

            <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
              Verify Your Identity
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-pretty text-sm leading-relaxed text-muted-foreground">
              Enter the 6-digit OTP sent to your registered{" "}
              {pending?.method === "email" ? "email" : "phone number"}
              {maskedContact ? (
                <span className="text-foreground"> {maskedContact}</span>
              ) : null}
              .
            </p>

            {demoCode && (
              <p className="mx-auto mt-3 inline-flex items-center gap-1 rounded-full glass px-3 py-1 text-xs text-muted-foreground">
                Demo code:{" "}
                <span className="font-mono font-semibold tracking-widest text-secondary">
                  {demoCode}
                </span>
              </p>
            )}

            <form onSubmit={handleVerify}>
              <div
                className={`mt-7 flex justify-center gap-2 sm:gap-3 ${
                  status === "error" ? "animate-shake" : ""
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
                    maxLength={OTP_LENGTH}
                    value={digit}
                    onChange={(e) => handleChange(i, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(i, e)}
                    aria-label={`Digit ${i + 1}`}
                    className={`size-12 rounded-xl border bg-white/[0.03] text-center text-lg font-semibold text-foreground outline-none transition-all sm:size-14 sm:text-xl ${
                      status === "error"
                        ? "border-destructive/70"
                        : digit
                          ? "border-primary/70 bg-primary/10 shadow-[0_0_18px_-6px_rgba(168,85,247,0.9)]"
                          : "border-input focus:border-primary/60 focus:bg-primary/5"
                    }`}
                  />
                ))}
              </div>

              {status === "error" && (
                <p className="mt-4 text-sm text-destructive" role="alert">
                  Incorrect code. Please try again.
                </p>
              )}

              <button
                type="submit"
                disabled={code.length !== OTP_LENGTH || status === "verifying"}
                className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === "verifying" ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Verifying
                  </>
                ) : (
                  "Verify OTP"
                )}
              </button>
            </form>

            <div className="mt-5 text-sm text-muted-foreground">
              {seconds > 0 ? (
                <span>
                  Resend OTP in{" "}
                  <span className="font-mono font-medium text-foreground">
                    0:{String(seconds).padStart(2, "0")}
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleResend}
                  className="inline-flex items-center gap-1.5 font-medium text-secondary transition-colors hover:text-foreground"
                >
                  <RotateCw className="size-3.5" />
                  Resend OTP
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </AuthShell>
  )
}

function SuccessState({ mode }: { mode: "login" | "signup" }) {
  return (
    <div className="flex flex-col items-center py-4">
      <div className="animate-pop-in relative flex size-20 items-center justify-center rounded-full bg-primary/15 ring-1 ring-primary/40">
        <span className="absolute inset-0 animate-pulse-ring rounded-full bg-primary/30" />
        <svg viewBox="0 0 52 52" className="size-12">
          <path
            className="check-path"
            fill="none"
            stroke="#C084FC"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14 27l8 8 16-18"
          />
        </svg>
      </div>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">
        Identity Verified
      </h1>
      <p className="mt-2 max-w-sm text-pretty text-sm leading-relaxed text-muted-foreground">
        {mode === "signup"
          ? "Welcome to SHEild. Taking you to your dashboard…"
          : "You're all set. Redirecting to your dashboard…"}
      </p>
      <Loader2 className="mt-5 size-5 animate-spin text-secondary" />
    </div>
  )
}

function maskContact(pending: PendingAuth) {
  const { contact, method } = pending
  if (method === "email") {
    const [user, domain] = contact.split("@")
    if (!domain) return contact
    const head = user.slice(0, 2)
    return `${head}${"*".repeat(Math.max(user.length - 2, 1))}@${domain}`
  }
  const digitsOnly = contact.replace(/\s/g, "")
  if (digitsOnly.length <= 4) return digitsOnly
  return `${"*".repeat(digitsOnly.length - 4)}${digitsOnly.slice(-4)}`
}
