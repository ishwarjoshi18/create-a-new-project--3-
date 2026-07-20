import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  UserCog,
  User,
  Phone,
  Mail,
  Users,
  ShieldCheck,
  LogOut,
  Settings,
  BellRing,
  MapPin,
  Moon,
  Award,
  Flame,
  Lock,
  Check,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import {
  CardSkeleton,
  EmptyState,
  ErrorState,
  PageLoader,
} from "@/components/sheild/states"
import { useToast } from "@/components/sheild/toast"
import { api, toErrorMessage } from "@/lib/api"
import { clearAuth, saveUser } from "@/lib/auth"
import { useAsync, useRequireAuth } from "@/lib/hooks"

// Accepts "+91 98765 43210" / "09876543210" and stores the bare 10 digits.
function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, "")
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1)
  return digits
}

export default function ProfilePage() {
  const navigate = useNavigate()
  const { user: cachedUser, ready } = useRequireAuth()
  const toast = useToast()
  const [loggingOut, setLoggingOut] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState("")
  const [form, setForm] = useState({ fullName: "", email: "", phone: "" })
  const [settings, setSettings] = useState({
    guardianAlerts: true,
    locationSharing: true,
    sosVibration: true,
    darkMode: true,
  })

  const { data: user, loading, error, reload, setData } = useAsync(async () => {
    const { user: fresh } = await api.getProfile()
    saveUser(fresh)
    return fresh
  }, { enabled: ready })

  // Seed the form once the profile arrives.
  useEffect(() => {
    if (!user) return
    setForm({
      fullName: user.fullName ?? "",
      email: user.email ?? "",
      phone: user.phone ?? "",
    })
  }, [user])

  const isDirty =
    !!user &&
    (form.fullName.trim() !== (user.fullName ?? "") ||
      form.email.trim().toLowerCase() !== (user.email ?? "") ||
      normalizePhone(form.phone) !== (user.phone ?? ""))

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")

    const fullName = form.fullName.trim()
    const email = form.email.trim().toLowerCase()
    const phone = normalizePhone(form.phone)

    if (fullName.length < 2) {
      setFormError("Please enter your full name.")
      return
    }
    if (!email.includes("@") || email.length < 5) {
      setFormError("Please enter a valid email address.")
      return
    }
    if (!/^\d{10}$/.test(phone)) {
      setFormError("Phone number must be exactly 10 digits.")
      return
    }

    setSaving(true)
    try {
      const { user: updated } = await api.updateProfile({
        fullName,
        email,
        phone,
      })
      saveUser(updated)
      setData(updated)
      toast.success("Profile updated")
    } catch (err) {
      setFormError(toErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function handleLogout() {
    setLoggingOut(true)
    clearAuth()
    setTimeout(() => navigate("/"), 500)
  }

  if (!ready) return <PageLoader />

  const profile = user ?? cachedUser
  const name = profile?.fullName ?? ""
  const initial = (name || "S").slice(0, 1).toUpperCase()
  const guardianCount = profile?.guardianIds?.length ?? 0
  const badges = profile?.badges ?? []

  const memberSince = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      })
    : "—"

  return (
    <AppPage
      title="Profile Settings"
      subtitle="Update your details and manage your account."
      icon={<UserCog className="size-6 text-secondary" />}
    >
      <div className="space-y-4">
        {error && <ErrorState message={error} onRetry={reload} />}

        <div className="flex items-center gap-4 rounded-2xl glass p-6">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-[linear-gradient(140deg,#A855F7,#EC4899)] text-2xl font-semibold text-primary-foreground">
            {initial}
          </span>
          <div className="min-w-0">
            <p className="text-lg font-semibold tracking-tight">
              {name || "SHEild user"}
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-secondary" />
              Protected member since {memberSince}
            </p>
            {profile?.sheildId && (
              <p className="mt-1 font-mono text-xs text-secondary">
                {profile.sheildId}
              </p>
            )}
          </div>
        </div>

        {loading && !user ? (
          <CardSkeleton className="h-28" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              icon={<Users className="size-4 text-secondary" />}
              value={String(guardianCount)}
              label="Linked guardians"
            />
            <StatTile
              icon={<ShieldCheck className="size-4 text-secondary" />}
              value={String(profile?.trustScore ?? 0)}
              label="Trust score"
            />
            <StatTile
              icon={<Flame className="size-4 text-secondary" />}
              value={String(profile?.safetyStreak ?? 0)}
              label="Current streak"
            />
            <StatTile
              icon={<Award className="size-4 text-secondary" />}
              value={profile?.safetyLevel ?? "Beginner"}
              label="Safety level"
            />
          </div>
        )}

        {/* Achievement badges */}
        <div className="rounded-2xl glass p-6">
          <h3 className="flex items-center gap-2 font-semibold tracking-tight">
            <Award className="size-4 text-secondary" />
            Achievements
          </h3>
          {loading && !user ? (
            <div className="mt-4">
              <CardSkeleton className="h-20" />
            </div>
          ) : badges.length > 0 ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {badges.map((badge) => (
                <div
                  key={badge.code}
                  className="flex items-center gap-3 rounded-xl border border-secondary/30 bg-secondary/5 p-3"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
                    <Award className="size-4 text-secondary" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium tracking-tight">
                      {badge.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(badge.unlockedAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              No badges yet. Complete your first journey to start unlocking
              achievements.
            </p>
          )}
        </div>

        {/* Account details — editable */}
        <form onSubmit={handleSave} className="rounded-2xl glass p-6">
          <h3 className="flex items-center gap-2 font-semibold tracking-tight">
            <UserCog className="size-4 text-secondary" />
            Account details
          </h3>
          <div className="mt-4 space-y-4">
            <Field
              label="Full name"
              icon={<User className="size-4 text-secondary" />}
              value={form.fullName}
              onChange={(v) => setForm((f) => ({ ...f, fullName: v }))}
              placeholder="Your name"
              disabled={saving}
            />
            <Field
              label="Email address"
              icon={<Mail className="size-4 text-secondary" />}
              value={form.email}
              onChange={(v) => setForm((f) => ({ ...f, email: v }))}
              placeholder="you@example.com"
              disabled={saving}
              inputMode="email"
            />
            <Field
              label="Phone number"
              icon={<Phone className="size-4 text-secondary" />}
              value={form.phone}
              onChange={(v) => setForm((f) => ({ ...f, phone: v }))}
              placeholder="9876543210"
              disabled={saving}
              inputMode="tel"
            />
          </div>

          {/* Read-only identity + safety values */}
          <div className="mt-4 space-y-4">
            <ReadOnlyField
              label="SHEild ID"
              icon={<ShieldCheck className="size-4 text-secondary" />}
              value={profile?.sheildId ?? ""}
            />
          </div>

          {formError && (
            <div className="mt-4">
              <ErrorState message={formError} />
            </div>
          )}

          <button
            type="submit"
            disabled={saving || !isDirty || !form.fullName.trim()}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-6px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? (
              <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
            ) : (
              <Check className="size-4" />
            )}
            {saving ? "Saving…" : isDirty ? "Save changes" : "No changes"}
          </button>

          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-secondary" />
            Your SHEild ID, trust score, safety level and streak are earned —
            they can&apos;t be edited.
          </p>
        </form>

        <div className="rounded-2xl glass p-6">
          <h3 className="flex items-center gap-2 font-semibold tracking-tight">
            <BellRing className="size-4 text-secondary" />
            Notifications
          </h3>
          <div className="mt-4 space-y-1">
            <Toggle
              icon={<Users className="size-4 text-secondary" />}
              label="Guardian alerts"
              desc="Notify guardians on SOS and journeys."
              enabled={settings.guardianAlerts}
              onToggle={() =>
                setSettings((s) => ({ ...s, guardianAlerts: !s.guardianAlerts }))
              }
            />
            <Toggle
              icon={<MapPin className="size-4 text-secondary" />}
              label="Location sharing"
              desc="Share live location during active journeys."
              enabled={settings.locationSharing}
              onToggle={() =>
                setSettings((s) => ({ ...s, locationSharing: !s.locationSharing }))
              }
            />
          </div>
        </div>

        <div className="rounded-2xl glass p-6">
          <h3 className="flex items-center gap-2 font-semibold tracking-tight">
            <Settings className="size-4 text-secondary" />
            Settings
          </h3>
          <div className="mt-4 space-y-1">
            <Toggle
              icon={<ShieldCheck className="size-4 text-secondary" />}
              label="SOS vibration"
              desc="Vibrate on emergency trigger and confirmation."
              enabled={settings.sosVibration}
              onToggle={() =>
                setSettings((s) => ({ ...s, sosVibration: !s.sosVibration }))
              }
            />
            <Toggle
              icon={<Moon className="size-4 text-secondary" />}
              label="Dark mode"
              desc="Use the dark SHEild theme across the app."
              enabled={settings.darkMode}
              onToggle={() =>
                setSettings((s) => ({ ...s, darkMode: !s.darkMode }))
              }
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate("/guardian")}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
        >
          <Users className="size-4 text-secondary" />
          Manage Guardian Circle
        </button>

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:opacity-60"
        >
          {loggingOut ? (
            <span className="size-4 animate-spin rounded-full border-2 border-secondary/40 border-t-secondary" />
          ) : (
            <LogOut className="size-4 text-secondary" />
          )}
          Log out
        </button>
      </div>
    </AppPage>
  )
}

function StatTile({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode
  value: string
  label: string
}) {
  return (
    <div className="rounded-2xl glass p-4">
      <span className="flex size-9 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
        {icon}
      </span>
      <p className="mt-3 line-clamp-1 text-lg font-semibold tracking-tight">
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function Field({
  label,
  icon,
  value,
  onChange,
  placeholder,
  disabled,
  inputMode,
}: {
  label: string
  icon: React.ReactNode
  value: string
  onChange: (v: string) => void
  placeholder: string
  disabled?: boolean
  inputMode?: "tel" | "text" | "email"
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </span>
      <span className="flex items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5 transition-colors focus-within:border-secondary/60">
        {icon}
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          inputMode={inputMode}
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />
      </span>
    </label>
  )
}

function ReadOnlyField({
  label,
  icon,
  value,
}: {
  label: string
  icon: React.ReactNode
  value: string
}) {
  return (
    <div className="block">
      <span className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </span>
      <span className="flex items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5">
        {icon}
        <span className="w-full truncate text-sm text-muted-foreground">
          {value || "—"}
        </span>
      </span>
    </div>
  )
}

function Toggle({
  icon,
  label,
  desc,
  enabled,
  onToggle,
}: {
  icon: React.ReactNode
  label: string
  desc: string
  enabled: boolean
  onToggle: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
          {icon}
        </span>
        <div>
          <p className="text-sm font-medium tracking-tight">{label}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{desc}</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={label}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-300 ${
          enabled ? "bg-[linear-gradient(120deg,#A855F7,#EC4899)]" : "bg-muted/50"
        }`}
      >
        <span
          className={`inline-block size-5 transform rounded-full bg-primary-foreground shadow transition-transform duration-300 ${
            enabled ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  )
}
