import { useNavigate, Link } from "react-router-dom"
import { useState } from "react"
import { ArrowRight, Mail, Phone, Lock, Eye, EyeOff, Loader2 } from "lucide-react"
import { AuthShell } from "@/components/sheild/auth-shell"
import { sendOtp, type AuthMethod } from "@/lib/otp"
import { api, toErrorMessage } from "@/lib/api"
import { saveSession } from "@/lib/auth"

export default function LoginPage() {
  const navigate = useNavigate()
  // Defaults to email: the backend authenticates users by email address.
  const [method, setMethod] = useState<AuthMethod>("email")
  const [contact, setContact] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")

    // The backend has no phone sign-in for users, only for guardians.
    if (method === "phone") {
      setError(
        "Phone login isn't available yet. Please sign in with your email address.",
      )
      return
    }

    const email = contact.trim().toLowerCase()

    if (!email.includes("@") || email.length < 5) {
      setError("Please enter a valid email address.")
      return
    }
    // Matches the backend's minimum so we fail fast instead of round-tripping.
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }

    setLoading(true)
    try {
      const { token, user } = await api.login({ email, password })

      saveSession(token, user)

      // Verification step: the account is already authenticated at this point.
      const code = sendOtp({
        mode: "login",
        method: "email",
        contact: email,
        name: user.fullName,
      })

      navigate(`/verify?${new URLSearchParams({ demo: code }).toString()}`)
    } catch (err) {
      setError(toErrorMessage(err))
      setLoading(false)
    }
  }

  return (
    <AuthShell badge="Welcome back to SHEild">
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        <h1 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          Log in to{" "}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            SHEild
          </span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Enter your credentials and we&apos;ll send a one-time passcode to
          confirm it&apos;s really you.
        </p>

        {/* Method toggle */}
        <div className="mt-6 grid grid-cols-2 gap-1 rounded-full glass p-1">
          {(["phone", "email"] as AuthMethod[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMethod(m)
                setContact("")
                setError("")
              }}
              className={`flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium capitalize transition-colors ${
                method === m
                  ? "bg-primary text-primary-foreground shadow-[0_0_20px_-6px_rgba(168,85,247,0.9)]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m === "phone" ? (
                <Phone className="size-4" />
              ) : (
                <Mail className="size-4" />
              )}
              {m}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {method === "phone" ? "Phone number" : "Email address"}
            </span>
            <span className="flex items-center gap-3 rounded-xl border border-input bg-white/[0.03] px-4 py-3 transition-colors focus-within:border-primary/60 focus-within:bg-primary/5">
              {method === "phone" ? (
                <Phone className="size-4 text-muted-foreground" />
              ) : (
                <Mail className="size-4 text-muted-foreground" />
              )}
              <input
                type={method === "phone" ? "tel" : "email"}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder={
                  method === "phone" ? "+91 98765 43210" : "you@example.com"
                }
                autoComplete={method === "phone" ? "tel" : "email"}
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

          <div className="flex justify-end">
            <Link
              to="/login"
              className="text-xs font-medium text-secondary transition-colors hover:text-foreground"
            >
              Forgot password?
            </Link>
          </div>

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
                Sending OTP
              </>
            ) : (
              <>
                Login
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        {/* Divider */}
        <div className="my-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">or</span>
          <span className="h-px flex-1 bg-border" />
        </div>

        <button
          type="button"
          className="inline-flex w-full items-center justify-center gap-3 rounded-full border border-input bg-white/[0.03] px-6 py-3 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-primary/5"
        >
          <GoogleIcon className="size-4" />
          Continue with Google
        </button>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          New to SHEild?{" "}
          <Link
            to="/signup"
            className="font-medium text-secondary transition-colors hover:text-foreground"
          >
            Create an account
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.4-1.66 4.1-5.5 4.1-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.9 3.4 14.7 2.4 12 2.4 6.9 2.4 2.8 6.5 2.8 11.7S6.9 21 12 21c5.9 0 9.8-4.1 9.8-9.9 0-.7-.1-1.2-.2-1.7H12z"
      />
    </svg>
  )
}
