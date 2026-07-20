import { useNavigate, Link } from "react-router-dom"
import { useState } from "react"
import {
  ArrowRight,
  Mail,
  Phone,
  User,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from "lucide-react"
import { AuthShell } from "@/components/sheild/auth-shell"
import { RoleToggle, IdCallout } from "@/components/sheild/role-toggle"
import { sendOtp } from "@/lib/otp"
import { api, toErrorMessage } from "@/lib/api"
import { saveSession } from "@/lib/auth"
import type { User as SheildUser } from "@/lib/types"

// The backend stores phone numbers as exactly 10 digits, so "+91 98765 43210"
// and "09876543210" are normalised before they are sent.
function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, "")
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1)
  return digits
}

export default function SignUpPage() {
  const navigate = useNavigate()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  // Holds the new account so the SHEild ID can be shown before verification.
  const [created, setCreated] = useState<{ user: SheildUser; code: string } | null>(
    null,
  )

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")

    const fullName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    const cleanPhone = normalizePhone(phone)

    if (fullName.length < 2) {
      setError("Please enter your full name.")
      return
    }
    if (!cleanEmail.includes("@") || cleanEmail.length < 5) {
      setError("Please enter a valid email address.")
      return
    }
    if (!/^\d{10}$/.test(cleanPhone)) {
      setError("Please enter a valid 10-digit phone number.")
      return
    }
    // Matches the backend minimum so we fail fast instead of round-tripping.
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }
    if (password !== confirm) {
      setError("Passwords do not match.")
      return
    }

    setLoading(true)
    try {
      await api.signup({
        fullName,
        email: cleanEmail,
        phone: cleanPhone,
        password,
      })

      // Signup does not return a token, so sign in immediately to get one.
      const { token, user } = await api.login({
        email: cleanEmail,
        password,
      })

      saveSession(token, user)

      const code = sendOtp({
        mode: "signup",
        method: "phone",
        contact: cleanPhone,
        name: user.fullName,
      })

      // Show the SHEild ID first — guardians need it to link, and this is the
      // only moment it is presented prominently.
      setCreated({ user, code })
      setLoading(false)
    } catch (err) {
      setError(toErrorMessage(err))
      setLoading(false)
    }
  }

  if (created) {
    return (
      <AuthShell badge="Account created">
        <div className="relative w-full max-w-md animate-pop-in overflow-hidden rounded-[1.75rem] glass p-7 text-center shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_30px_-6px_rgba(168,85,247,0.95)]">
            <ShieldCheck className="size-7 text-white" />
          </span>

          <h1 className="mt-5 text-2xl font-semibold tracking-tight">
            Welcome, {created.user.fullName.split(" ")[0]}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Your SHEild account is ready. One more step to verify it&apos;s you.
          </p>

          <div className="mt-6">
            <IdCallout
              id={created.user.sheildId}
              label="Your SHEild ID"
              caption="Share this with people you trust — they use it to register as your guardian and receive your live location."
            />
          </div>

          <button
            type="button"
            onClick={() =>
              navigate(
                `/verify?${new URLSearchParams({ demo: created.code }).toString()}`,
              )
            }
            className="group mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-[1.02]"
          >
            Verify my account
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </button>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell badge="Create your SHEild account">
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        <RoleToggle role="user" mode="signup" />

        <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          Join the{" "}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            Circle
          </span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Create your account and we&apos;ll send a one-time passcode to verify
          your identity.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <Field
            icon={<User className="size-4 text-muted-foreground" />}
            label="Full name"
          >
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aanya Sharma"
              autoComplete="name"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<Mail className="size-4 text-muted-foreground" />}
            label="Email address"
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<Phone className="size-4 text-muted-foreground" />}
            label="Phone number"
          >
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              autoComplete="tel"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<Lock className="size-4 text-muted-foreground" />}
            label="Password"
            trailing={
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
            }
          >
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a password"
              autoComplete="new-password"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<Lock className="size-4 text-muted-foreground" />}
            label="Confirm password"
          >
            <input
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Re-enter your password"
              autoComplete="new-password"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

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
                Create Account
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already protected?{" "}
          <Link
            to="/login"
            className="font-medium text-secondary transition-colors hover:text-foreground"
          >
            Log in
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}

function Field({
  icon,
  label,
  children,
  trailing,
}: {
  icon: React.ReactNode
  label: string
  children: React.ReactNode
  trailing?: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex items-center gap-3 rounded-xl border border-input bg-white/[0.03] px-4 py-3 transition-colors focus-within:border-primary/60 focus-within:bg-primary/5">
        {icon}
        {children}
        {trailing}
      </span>
    </label>
  )
}
