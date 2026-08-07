import { useNavigate, Link } from "react-router-dom"
import { useState } from "react"
import { ArrowRight, Mail, Lock, Eye, EyeOff, Loader2, Info, Sparkles } from "lucide-react"
import { AuthShell } from "@/components/sheild/auth-shell"
import { RoleToggle } from "@/components/sheild/role-toggle"
import { PhoneVerification } from "@/components/sheild/phone-verification-lazy"
import { api, toErrorMessage } from "@/lib/api"
import { saveSession } from "@/lib/auth"
import { startDemoSession } from "@/lib/demoData"
import { useTranslation } from "@/src/i18n/useTranslation"
import type { User as SheildUser } from "@/lib/types"

export default function LoginPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [contact, setContact] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  // The backend issues the JWT once the password checks out, but it is held
  // in memory — never written to storage — until the SMS code proves the
  // person also holds the phone number ON THE ACCOUNT. Verifying a number the
  // visitor typed themselves would prove nothing.
  const [pending, setPending] = useState<{
    token: string
    user: SheildUser
  } | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")

    const email = contact.trim().toLowerCase()
    // Leading/trailing spaces are never part of the password: trimming here
    // means a stray space typed on a phone keyboard can't turn a correct
    // password into a "wrong" one.
    const trimmedPassword = password.trim()

    if (!email.includes("@") || email.length < 5) {
      setError(t("auth.invalidEmail"))
      return
    }
    if (!trimmedPassword) {
      setError(t("auth.passwordNoSpaces"))
      return
    }
    // Matches the backend's minimum so we fail fast instead of round-tripping.
    if (trimmedPassword.length < 8) {
      setError(t("auth.passwordMin8"))
      return
    }

    setLoading(true)
    try {
      const { token, user } = await api.login({ email, password: trimmedPassword })
      setPending({ token, user })
      setLoading(false)
    } catch (err) {
      setError(toErrorMessage(err))
      setLoading(false)
    }
  }

  // Only after the SMS code is confirmed does the session become real.
  function completeLogin() {
    if (!pending) return
    saveSession(pending.token, pending.user)
    navigate("/dashboard", { replace: true })
  }

  // No registration form, no login form, no OTP — but a real backend call:
  // the server creates and signs in to a real account, saved through the
  // exact same saveSession() a normal login uses. Every page downstream, and
  // every API call it makes, treats this exactly like a signed-in user
  // because it is one.
  async function handleTryDemo() {
    setError("")
    setDemoLoading(true)
    try {
      await startDemoSession()
      navigate("/dashboard", { replace: true })
    } catch (err) {
      setError(toErrorMessage(err))
      setDemoLoading(false)
    }
  }

  if (pending) {
    return (
      <AuthShell badge={t("auth.verifyBadge")}>
        <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
          <PhoneVerification
            phone={pending.user.phone}
            title={t("auth.twoStepTitle")}
            actionLabel={t("auth.verifySignIn")}
            onVerified={completeLogin}
            onBack={() => setPending(null)}
          />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell badge={t("auth.welcomeBackBadge")}>
      <div className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] glass p-7 shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)] sm:p-9">
        <RoleToggle role="user" mode="login" />

        <h1 className="mt-6 text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
          {/* "SHEild" is the brand and stays untranslated in both languages. */}
          {t("auth.loginTitlePrefix")}{" "}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            SHEild
          </span>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("auth.loginSubtitle")}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t("auth.emailLabel")}
            </span>
            <span className="flex items-center gap-3 rounded-xl border border-input bg-white/[0.03] px-4 py-3 transition-colors focus-within:border-primary/60 focus-within:bg-primary/5">
              <Mail className="size-4 text-muted-foreground" />
              <input
                type="email"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
              />
            </span>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t("auth.passwordLabel")}
            </span>
            <span className="flex items-center gap-3 rounded-xl border border-input bg-white/[0.03] px-4 py-3 transition-colors focus-within:border-primary/60 focus-within:bg-primary/5">
              <Lock className="size-4 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onBlur={() => setPassword((v) => v.trim())}
                placeholder={t("auth.passwordPlaceholder")}
                autoComplete="current-password"
                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
              />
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
            </span>
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setNotice(t("auth.forgotNotice"))}
              className="text-xs font-medium text-secondary transition-colors hover:text-foreground"
            >
              {t("auth.forgotPassword")}
            </button>
          </div>

          {notice && (
            <p className="flex items-start gap-2 rounded-xl border border-border bg-input/25 p-3 text-xs leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0 text-secondary" />
              {notice}
            </p>
          )}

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
                {t("auth.checkingCredentials")}
              </>
            ) : (
              <>
                {t("auth.login")}
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <button
          type="button"
          onClick={handleTryDemo}
          disabled={demoLoading || loading}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border border-secondary/40 bg-secondary/5 px-6 py-3 text-sm font-medium text-secondary transition-colors hover:border-secondary/60 hover:bg-secondary/10 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {demoLoading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Sparkles className="size-4" />
          )}
          {t("auth.tryDemo")}
        </button>
        <p className="mt-2 text-center text-xs text-muted-foreground">
          {t("auth.tryDemoCaption")}
        </p>

        {/* Divider */}
        <div className="my-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">{t("auth.or")}</span>
          <span className="h-px flex-1 bg-border" />
        </div>

        {/* Social sign-in has no backend route yet, so it states that plainly
            rather than silently doing nothing when clicked. */}
        <button
          type="button"
          onClick={() => setNotice(t("auth.googleNotice"))}
          className="inline-flex w-full items-center justify-center gap-3 rounded-full border border-input bg-white/[0.03] px-6 py-3 text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-foreground"
        >
          <GoogleIcon className="size-4" />
          {t("auth.continueWithGoogle")}
          <span className="rounded-full bg-secondary/15 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide text-secondary">
            {t("auth.soon")}
          </span>
        </button>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {t("auth.newToSheild")}{" "}
          <Link
            to="/signup"
            className="font-medium text-secondary transition-colors hover:text-foreground"
          >
            {t("auth.createAccount")}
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
