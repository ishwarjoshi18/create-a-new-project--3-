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
import { PhoneVerification } from "@/components/sheild/phone-verification-lazy"
import { api, toErrorMessage } from "@/lib/api"
import { normalizePhone } from "@/lib/utils"
import { saveSession } from "@/lib/auth"
import { useTranslation } from "@/src/i18n/useTranslation"
import type { User as SheildUser } from "@/lib/types"

export default function SignUpPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  // Details are held here until Firebase proves the phone. No account exists
  // until then — the backend signup call happens after verification.
  const [pending, setPending] = useState<{
    fullName: string
    email: string
    phone: string
    password: string
  } | null>(null)
  const [created, setCreated] = useState<SheildUser | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")

    const fullName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    const cleanPhone = normalizePhone(phone)
    // Leading/trailing spaces are never part of the password: trimming here
    // means a stray space typed on a phone keyboard can't turn a correct
    // password into a "wrong" one, and two accidental spaces don't count
    // toward the minimum length.
    const trimmedPassword = password.trim()
    const trimmedConfirm = confirm.trim()

    if (fullName.length < 2) {
      setError(t("auth.enterFullName"))
      return
    }
    if (!cleanEmail.includes("@") || cleanEmail.length < 5) {
      setError(t("auth.invalidEmail"))
      return
    }
    if (!/^\d{10}$/.test(cleanPhone)) {
      setError(t("auth.invalidPhone10"))
      return
    }
    if (!trimmedPassword) {
      setError(t("auth.passwordNoSpaces"))
      return
    }
    // Matches the backend minimum so we fail fast instead of round-tripping.
    if (trimmedPassword.length < 8) {
      setError(t("auth.passwordMin8"))
      return
    }
    if (trimmedPassword !== trimmedConfirm) {
      setError(t("auth.passwordsNoMatch"))
      return
    }

    // Nothing is created yet: the phone is verified first.
    setPending({
      fullName,
      email: cleanEmail,
      phone: cleanPhone,
      password: trimmedPassword,
    })
  }

  // Runs only after Firebase confirms the SMS code. From here the existing
  // backend flow is unchanged: signup, then login for the JWT.
  async function createAccount() {
    if (!pending) return

    setLoading(true)
    try {
      await api.signup(pending)

      // Signup does not return a token, so sign in immediately to get one.
      const { token, user } = await api.login({
        email: pending.email,
        password: pending.password,
      })

      saveSession(token, user)
      setCreated(user)
    } catch (err) {
      // Surfaced inside the verification step, which offers a way back.
      throw new Error(toErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  if (created) {
    return (
      <AuthShell badge={t("auth.accountCreatedBadge")}>
        <div className="relative w-full max-w-md animate-pop-in overflow-hidden rounded-[1.75rem] glass p-7 text-center shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_30px_-6px_rgba(168,85,247,0.95)]">
            <ShieldCheck className="size-7 text-white" />
          </span>

          <h1 className="mt-5 text-2xl font-semibold tracking-tight">
            {t("auth.welcomeName", { name: created.fullName.split(" ")[0] })}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t("auth.phoneVerifiedReady")}
          </p>

          <div className="mt-6">
            <IdCallout
              id={created.sheildId}
              label={t("auth.yourSheildId")}
              caption={t("auth.sheildIdCaption")}
            />
          </div>

          <button
            type="button"
            onClick={() => navigate("/dashboard", { replace: true })}
            className="group mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-[1.02]"
          >
            {t("auth.goToDashboard")}
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </button>
        </div>
      </AuthShell>
    )
  }

  if (pending) {
    return (
      <AuthShell badge={t("auth.verifyPhoneBadge")}>
        <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <PhoneVerification
            phone={pending.phone}
            title={t("auth.confirmNumberTitle")}
            actionLabel={t("auth.verifyCreateAccount")}
            onVerified={createAccount}
            onBack={() => setPending(null)}
          />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell badge={t("auth.createBadge")}>
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        <RoleToggle role="user" mode="signup" />

        <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          {t("auth.joinTitlePrefix")}{" "}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            {t("auth.joinTitleHighlight")}
          </span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("auth.signupSubtitle")}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <Field
            icon={<User className="size-4 text-muted-foreground" />}
            label={t("auth.fullName")}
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
            label={t("auth.emailLabel")}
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
            label={t("auth.phoneNumber")}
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
            label={t("auth.passwordLabel")}
            trailing={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t("common.hidePassword") : t("common.showPassword")}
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
              onBlur={() => setPassword((v) => v.trim())}
              placeholder={t("auth.createPasswordPlaceholder")}
              autoComplete="new-password"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </Field>

          <Field
            icon={<Lock className="size-4 text-muted-foreground" />}
            label={t("auth.confirmPassword")}
          >
            <input
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              onBlur={() => setConfirm((v) => v.trim())}
              placeholder={t("auth.confirmPasswordPlaceholder")}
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
                {t("common.pleaseWait")}
              </>
            ) : (
              <>
                {t("common.continue")}
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {t("auth.alreadyProtected")}{" "}
          <Link
            to="/login"
            className="font-medium text-secondary transition-colors hover:text-foreground"
          >
            {t("auth.logInLink")}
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
