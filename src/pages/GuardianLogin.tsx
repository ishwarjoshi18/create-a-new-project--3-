import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ArrowRight, Phone, Lock, Eye, EyeOff, Loader2 } from "lucide-react"

import { AuthShell } from "@/components/sheild/auth-shell"
import { RoleToggle } from "@/components/sheild/role-toggle"
import { PhoneVerification } from "@/components/sheild/phone-verification-lazy"
import { api, toErrorMessage } from "@/lib/api"
import { saveGuardianSession } from "@/lib/auth"
import { normalizePhone } from "@/lib/utils"

export default function GuardianLoginPage() {
  const navigate = useNavigate()
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  // The phone is the guardian's account identifier, so proving it before the
  // backend call verifies the account itself.
  const [pending, setPending] = useState<{ phone: string; password: string } | null>(
    null,
  )

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")

    const cleanPhone = normalizePhone(phone)

    // Guardians sign in by phone — the backend has no email login for them.
    if (!/^\d{10}$/.test(cleanPhone)) {
      setError("Please enter the 10-digit phone number you registered with.")
      return
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }

    setPending({ phone: cleanPhone, password })
  }

  // Runs only after the SMS code is confirmed.
  async function signIn() {
    if (!pending) return

    setLoading(true)
    try {
      const { token, guardian } = await api.guardianLogin(pending)
      saveGuardianSession(token, guardian)
      navigate("/guardian/portal", { replace: true })
    } catch (err) {
      throw new Error(toErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  if (pending) {
    return (
      <AuthShell badge="Verify it's you">
        <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <PhoneVerification
            phone={pending.phone}
            title="Two-step verification"
            actionLabel="Verify & sign in"
            onVerified={signIn}
            onBack={() => setPending(null)}
          />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell badge="Guardian sign in">
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        <RoleToggle role="guardian" mode="login" />

        <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          Guardian{" "}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            portal
          </span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Sign in to see the live status of the person you look after.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Phone number
            </span>
            <span className="flex items-center gap-3 rounded-xl border border-input bg-white/[0.03] px-4 py-3 transition-colors focus-within:border-primary/60 focus-within:bg-primary/5">
              <Phone className="size-4 text-muted-foreground" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                autoComplete="tel"
                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
              />
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Password
            </span>
            <span className="flex items-center gap-3 rounded-xl border border-input bg-white/[0.03] px-4 py-3 transition-colors focus-within:border-primary/60 focus-within:bg-primary/5">
              <Lock className="size-4 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </span>
          </label>

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="group mt-1 inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Please wait
              </>
            ) : (
              <>
                Enter portal
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          New guardian?{" "}
          <Link
            to="/guardian/signup"
            className="font-medium text-secondary transition-colors hover:text-foreground"
          >
            Register your account
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}
