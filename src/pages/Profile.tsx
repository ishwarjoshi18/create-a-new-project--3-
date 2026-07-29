import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  User,
  Phone,
  Mail,
  Users,
  ShieldCheck,
  Award,
  Flame,
  Check,
  Route as RouteIcon,
  Siren,
  Settings as SettingsIcon,
  Copy,
  CalendarDays,
  TrendingUp,
} from "lucide-react"
import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { Particles } from "@/components/sheild/particles"
import { CardSkeleton, ErrorState, PageLoader } from "@/components/sheild/states"
import { AiCard } from "@/components/sheild/ai-card"
import { useToast } from "@/components/sheild/toast"
import { api, toErrorMessage } from "@/lib/api"
import { saveUser } from "@/lib/auth"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { formatDistance, formatDuration } from "@/lib/geo"
import { normalizePhone } from "@/lib/utils"

export default function ProfilePage() {
  const navigate = useNavigate()
  const { user: cachedUser, ready } = useRequireAuth()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState("")
  const [form, setForm] = useState({ fullName: "", email: "", phone: "" })
  const [copied, setCopied] = useState(false)

  const { data: user, loading, error, reload, setData } = useAsync(async () => {
    const { user: fresh } = await api.getProfile()
    saveUser(fresh)
    return fresh
  }, { enabled: ready })

  // Real guardian circle, used for the emergency contacts section.
  const { data: guardianData } = useAsync(() => api.getGuardians(), {
    enabled: ready,
  })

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

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Couldn't copy — select the ID to copy it manually.")
    }
  }

  if (!ready) return <PageLoader />

  const profile = user ?? cachedUser
  const name = profile?.fullName ?? ""
  const initials =
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "S"

  const guardians = guardianData?.guardians ?? []
  const guardianCount = profile?.guardianIds?.length ?? guardians.length
  const badges = profile?.badges ?? []
  const stats = profile?.stats
  const trustScore = profile?.trustScore ?? 0

  const memberSince = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      })
    : null

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.32),transparent_60%)] blur-3xl" />
      </div>
      <Particles count={10} />

      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-14 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-5xl">
          {error && (
            <div className="mb-4">
              <ErrorState message={error} onRetry={reload} />
            </div>
          )}

          {loading && !user ? (
            <div className="space-y-4">
              <CardSkeleton className="h-48" />
              <CardSkeleton className="h-64" />
            </div>
          ) : (
            <>
              {/* Identity header */}
              <section className="overflow-hidden rounded-2xl glass">
                <div className="h-24 bg-[linear-gradient(120deg,rgba(168,85,247,0.45),rgba(236,72,153,0.35))]" />
                <div className="px-5 pb-6 sm:px-7">
                  <div className="-mt-12 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="flex items-end gap-4">
                      <span className="flex size-24 shrink-0 items-center justify-center rounded-3xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] text-3xl font-semibold text-white ring-4 ring-background shadow-[0_12px_40px_-12px_rgba(168,85,247,0.9)]">
                        {initials}
                      </span>
                      <div className="min-w-0 pb-1">
                        <h1 className="truncate text-2xl font-semibold tracking-tight">
                          {name || "Your profile"}
                        </h1>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {profile?.sheildId && (
                            <button
                              type="button"
                              onClick={() => copyId(profile.sheildId)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary/10 px-2.5 py-1 font-mono text-xs text-secondary transition-colors hover:bg-secondary/20"
                            >
                              {profile.sheildId}
                              {copied ? (
                                <Check className="size-3" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                            </button>
                          )}
                          {profile?.safetyLevel && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-secondary ring-1 ring-primary/40">
                              <ShieldCheck className="size-3" />
                              {profile.safetyLevel}
                            </span>
                          )}
                          {profile?.safetyBadge && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-300 ring-1 ring-amber-400/40">
                              <Award className="size-3" />
                              {profile.safetyBadge}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate("/settings")}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
                    >
                      <SettingsIcon className="size-4 text-secondary" />
                      Settings
                    </button>
                  </div>

                  {memberSince && (
                    <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarDays className="size-3.5 text-secondary" />
                      Member since {memberSince}
                    </p>
                  )}
                </div>
              </section>

              <AiCard context="profile" className="mt-4" />

              {/* Score + counters */}
              <section className="mt-4 grid gap-4 lg:grid-cols-3">
                <TrustScoreCard
                  score={trustScore}
                  streak={profile?.safetyStreak ?? 0}
                  longestStreak={profile?.longestSafetyStreak ?? 0}
                />

                <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:grid-cols-2">
                  <Counter
                    icon={<RouteIcon className="size-4" />}
                    label="Total journeys"
                    value={stats?.totalJourneys ?? 0}
                  />
                  <Counter
                    icon={<ShieldCheck className="size-4" />}
                    label="Safe journeys"
                    value={profile?.totalSafeJourneys ?? stats?.completedJourneys ?? 0}
                  />
                  <Counter
                    icon={<Users className="size-4" />}
                    label="Guardians"
                    value={guardianCount}
                    action={() => navigate("/guardian")}
                  />
                  <Counter
                    icon={<Siren className="size-4" />}
                    label="Emergencies"
                    value={profile?.emergencyCount ?? stats?.emergencyJourneys ?? 0}
                    tone={
                      (profile?.emergencyCount ?? 0) > 0 ? "text-rose-300" : undefined
                    }
                  />
                </div>
              </section>

              {/* Journey statistics */}
              {stats && (
                <section className="mt-4 rounded-2xl glass p-5 sm:p-6">
                  <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    <TrendingUp className="size-4 text-secondary" />
                    Journey statistics
                  </h2>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    <Stat label="Completed" value={String(stats.completedJourneys ?? 0)} />
                    <Stat label="Night journeys" value={String(stats.nightJourneys ?? 0)} />
                    <Stat label="Cancelled" value={String(stats.cancelledJourneys ?? 0)} />
                    <Stat
                      label="Distance covered"
                      value={
                        stats.totalDistanceMeters
                          ? formatDistance(stats.totalDistanceMeters)
                          : "—"
                      }
                    />
                    <Stat
                      label="Time travelled"
                      value={
                        stats.totalDurationSeconds
                          ? formatDuration(stats.totalDurationSeconds)
                          : "—"
                      }
                    />
                    <Stat
                      label="Average journey"
                      value={
                        stats.averageJourneyDurationSeconds
                          ? formatDuration(stats.averageJourneyDurationSeconds)
                          : "—"
                      }
                    />
                  </div>
                </section>
              )}

              {/* Badges */}
              <section className="mt-4 rounded-2xl glass p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  <Award className="size-4 text-secondary" />
                  Badges &amp; achievements
                </h2>
                {badges.length > 0 ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {badges.map((badge) => (
                      <div
                        key={badge.code}
                        className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3.5"
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 ring-1 ring-amber-400/40">
                          <Award className="size-5 text-amber-300" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {badge.name}
                          </p>
                          <p className="text-[0.7rem] text-muted-foreground">
                            {badge.unlockedAt
                              ? `Unlocked ${new Date(badge.unlockedAt).toLocaleDateString()}`
                              : "Unlocked"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-border bg-input/25 p-4 text-sm text-muted-foreground">
                    No badges yet. Complete journeys safely to start unlocking
                    achievements.
                  </p>
                )}
              </section>

              {/* Emergency contacts */}
              <section className="mt-4 rounded-2xl glass p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    <Users className="size-4 text-secondary" />
                    Emergency contacts
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigate("/guardian")}
                    className="text-xs font-medium text-secondary transition-colors hover:text-foreground"
                  >
                    Manage circle
                  </button>
                </div>

                {guardians.length > 0 ? (
                  <div className="mt-4 space-y-2.5">
                    {guardians.map((g) => (
                      <div
                        key={g._id}
                        className="flex items-center gap-3 rounded-xl border border-border bg-input/25 p-3.5"
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-secondary ring-1 ring-primary/40">
                          {g.guardianName.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                            <span className="truncate">{g.guardianName}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide ${
                                g.isRegistered
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-muted/40 text-muted-foreground"
                              }`}
                            >
                              {g.isRegistered ? "Registered" : "Contact only"}
                            </span>
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {g.relation} · {g.phone}
                          </p>
                        </div>
                        <a
                          href={`tel:${g.phone}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-secondary/40 bg-secondary/5 px-3 py-1.5 text-xs font-medium text-secondary transition-colors hover:bg-secondary/15"
                        >
                          <Phone className="size-3.5" />
                          Call
                        </a>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-border bg-input/25 p-4 text-sm text-muted-foreground">
                    No emergency contacts yet. Add trusted people so they&apos;re
                    alerted the moment you need help.
                  </p>
                )}
              </section>

              {/* Account details */}
              <section className="mt-4 rounded-2xl glass p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  <User className="size-4 text-secondary" />
                  Account details
                </h2>

                <form onSubmit={handleSave} className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Full name"
                      icon={<User className="size-4 text-secondary" />}
                      value={form.fullName}
                      onChange={(v) => setForm((f) => ({ ...f, fullName: v }))}
                      placeholder="Your full name"
                    />
                    <Field
                      label="Phone number"
                      icon={<Phone className="size-4 text-secondary" />}
                      value={form.phone}
                      onChange={(v) => setForm((f) => ({ ...f, phone: v }))}
                      placeholder="+91 98765 43210"
                      inputMode="tel"
                    />
                  </div>
                  <Field
                    label="Email address"
                    icon={<Mail className="size-4 text-secondary" />}
                    value={form.email}
                    onChange={(v) => setForm((f) => ({ ...f, email: v }))}
                    placeholder="you@example.com"
                    type="email"
                  />

                  {formError && (
                    <p className="text-sm text-destructive" role="alert">
                      {formError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={saving || !isDirty}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:px-8"
                  >
                    {saving ? (
                      <>
                        <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                        Saving…
                      </>
                    ) : isDirty ? (
                      <>
                        <Check className="size-4" />
                        Save changes
                      </>
                    ) : (
                      "No changes"
                    )}
                  </button>
                </form>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function TrustScoreCard({
  score,
  streak,
  longestStreak,
}: {
  score: number
  streak: number
  longestStreak: number
}) {
  const radius = 46
  const circumference = 2 * Math.PI * radius
  const offset =
    circumference - (Math.min(100, Math.max(0, score)) / 100) * circumference

  return (
    <div className="rounded-2xl glass p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        <ShieldCheck className="size-4 text-secondary" />
        Trust score
      </h2>

      <div className="mt-4 flex items-center gap-5">
        <div className="relative shrink-0">
          <svg width="120" height="120" viewBox="0 0 120 120" className="-rotate-90">
            <defs>
              <linearGradient id="trustGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#A855F7" />
                <stop offset="100%" stopColor="#EC4899" />
              </linearGradient>
            </defs>
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              strokeWidth="9"
              className="stroke-muted/40"
            />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              strokeWidth="9"
              strokeLinecap="round"
              stroke="url(#trustGradient)"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              style={{
                transition: "stroke-dashoffset 1.1s cubic-bezier(0.22,1,0.36,1)",
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-semibold tracking-tight text-secondary">
              {score}
            </span>
            <span className="text-[0.65rem] text-muted-foreground">/ 100</span>
          </div>
        </div>

        <div className="min-w-0 space-y-2.5">
          <p className="flex items-center gap-1.5 text-sm">
            <Flame className="size-4 shrink-0 text-secondary" />
            <span className="font-semibold text-foreground">{streak}</span>
            <span className="text-muted-foreground">current streak</span>
          </p>
          <p className="flex items-center gap-1.5 text-sm">
            <Award className="size-4 shrink-0 text-amber-300" />
            <span className="font-semibold text-foreground">{longestStreak}</span>
            <span className="text-muted-foreground">personal best</span>
          </p>
        </div>
      </div>
    </div>
  )
}

function Counter({
  icon,
  label,
  value,
  tone,
  action,
}: {
  icon: React.ReactNode
  label: string
  value: number
  tone?: string
  action?: () => void
}) {
  const content = (
    <>
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="text-secondary">{icon}</span>
        {label}
      </span>
      <p
        className={`mt-2 text-2xl font-semibold tracking-tight text-foreground ${
          tone ?? ""
        }`}
      >
        {value}
      </p>
    </>
  )

  if (action) {
    return (
      <button
        type="button"
        onClick={action}
        className="rounded-2xl glass p-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_24px_-10px_rgba(168,85,247,0.8)]"
      >
        {content}
      </button>
    )
  }

  return <div className="rounded-2xl glass p-4">{content}</div>
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-input/25 p-3">
      <span className="block text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 block truncate text-sm font-semibold text-foreground">
        {value}
      </span>
    </div>
  )
}

function Field({
  label,
  icon,
  value,
  onChange,
  placeholder,
  type = "text",
  inputMode,
}: {
  label: string
  icon: React.ReactNode
  value: string
  onChange: (value: string) => void
  placeholder: string
  type?: string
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
          type={type}
          inputMode={inputMode}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </span>
    </label>
  )
}
