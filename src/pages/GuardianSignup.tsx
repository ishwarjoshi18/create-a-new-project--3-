import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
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
  Info,
} from "lucide-react"

import { AuthShell } from "@/components/sheild/auth-shell"
import { RoleToggle, IdCallout } from "@/components/sheild/role-toggle"
import { PhoneVerification } from "@/components/sheild/phone-verification-lazy"
import { api, toErrorMessage } from "@/lib/api"
import { normalizePhone } from "@/lib/utils"
import { RELATIONS, type GuardianAccount } from "@/lib/types"

export default function GuardianSignupPage() {
  const navigate = useNavigate()

  const [sheildId, setSheildId] = useState("")
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [email, setEmail] = useState("")
  const [relation, setRelation] = useState<string>("Mother")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [created, setCreated] = useState<GuardianAccount | null>(null)
  // Held until Firebase proves the phone; no guardian record exists before that.
  const [pending, setPending] = useState<{
    sheildId: string
    guardianName: string
    phone: string
    email?: string
    password: string
    relation: string
  } | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")

    const cleanId = sheildId.trim().toUpperCase()
    const fullName = name.trim()
    const cleanPhone = normalizePhone(phone)
    const cleanEmail = email.trim().toLowerCase()

    if (!/^SHD-\d{6}$/.test(cleanId)) {
      setError("Enter the SHEild ID of the person you protect, e.g. SHD-123456.")
      return
    }
    if (fullName.length < 2) {
      setError("Please enter your full name.")
      return
    }
    if (!/^\d{10}$/.test(cleanPhone)) {
      setError("Please enter a valid 10-digit phone number.")
      return
    }
    if (cleanEmail && (!cleanEmail.includes("@") || cleanEmail.length < 5)) {
      setError("Please enter a valid email address, or leave it blank.")
      return
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.")
      return
    }
    if (password !== confirm) {
      setError("Passwords do not match.")
      return
    }

    // Verify the phone first; the account is created afterwards.
    setPending({
      sheildId: cleanId,
      guardianName: fullName,
      phone: cleanPhone,
      email: cleanEmail || undefined,
      password,
      relation,
    })
  }

  // Runs only after the SMS code is confirmed.
  async function createGuardian() {
    if (!pending) return

    setLoading(true)
    try {
      const { guardian } = await api.guardianSignup(pending)
      setCreated(guardian)
    } catch (err) {
      throw new Error(toErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  // Success step: the guardian ID is the only place this is shown.
  if (created) {
    return (
      <AuthShell badge="Guardian account created">
        <div className="relative w-full max-w-md animate-pop-in overflow-hidden rounded-[1.75rem] glass p-7 text-center shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_30px_-6px_rgba(168,85,247,0.95)]">
            <ShieldCheck className="size-7 text-white" />
          </span>

          <h1 className="mt-5 text-2xl font-semibold tracking-tight">
            Welcome, {created.guardianName.split(" ")[0]}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            You&apos;re now watching over{" "}
            <span className="font-medium text-foreground">{sheildId.toUpperCase()}</span>
            .
          </p>

          <div className="mt-6">
            <IdCallout
              id={created.guardianId}
              label="Your Guardian ID"
              caption="Keep this safe — it identifies your guardian account. You sign in with your phone number and password."
            />
          </div>

          <button
            type="button"
            onClick={() => navigate("/guardian/login")}
            className="group mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-[1.02]"
          >
            Continue to sign in
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </button>
        </div>
      </AuthShell>
    )
  }

  if (pending) {
    return (
      <AuthShell badge="Verify your phone">
        <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <PhoneVerification
            phone={pending.phone}
            title="Confirm your number"
            actionLabel="Verify & register"
            onVerified={createGuardian}
            onBack={() => setPending(null)}
          />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell badge="Become a guardian">
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        <RoleToggle role="guardian" mode="signup" />

        <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          Protect someone you{" "}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            love
          </span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Register with their SHEild ID to receive their live location and
          emergency alerts.
        </p>

        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-border bg-input/25 p-3">
          <Info className="mt-0.5 size-4 shrink-0 text-secondary" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Ask the person you protect for their SHEild ID — it&apos;s shown at
            the top of their profile.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
          <Field
            icon={<ShieldCheck className="size-4 text-muted-foreground" />}
            label="Their SHEild ID"
          >
            <input
              type="text"
              value={sheildId}
              onChange={(e) => setSheildId(e.target.value)}
              placeholder="SHD-123456"
              autoComplete="off"
              className="w-full bg-transparent font-mono text-sm uppercase text-foreground outline-none placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<User className="size-4 text-muted-foreground" />}
            label="Your full name"
          >
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Meera Sharma"
              autoComplete="name"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<Phone className="size-4 text-muted-foreground" />}
            label="Your phone number"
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
            icon={<Mail className="size-4 text-muted-foreground" />}
            label="Your email (optional)"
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

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Your relation to them
            </span>
            <select
              value={relation}
              onChange={(e) => setRelation(e.target.value)}
              className="rounded-xl border border-input bg-white/[0.03] px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-primary/60"
            >
              {RELATIONS.map((r) => (
                <option key={r} value={r} className="bg-[#121838]">
                  {r}
                </option>
              ))}
            </select>
          </label>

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
                Please wait
              </>
            ) : (
              <>
                Continue
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already registered?{" "}
          <Link
            to="/guardian/login"
            className="font-medium text-secondary transition-colors hover:text-foreground"
          >
            Sign in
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
