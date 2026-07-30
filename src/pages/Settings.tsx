import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Settings as SettingsIcon,
  BellRing,
  Lock,
  Languages,
  MapPin,
  Palette,
  Siren,
  UserCog,
  LogOut,
  Info,
  Check,
  Users,
  Trash2,
  Smartphone,
} from "lucide-react"

import { Sidebar, SIDEBAR_WIDTH_CLASS } from "@/components/sheild/sidebar"
import { Particles } from "@/components/sheild/particles"
import { PageLoader } from "@/components/sheild/states"
import { useToast } from "@/components/sheild/toast"
import {
  forgetDevice,
  getDeviceId,
  inspectSession,
  listDevices,
  secureLogout,
  type KnownDevice,
} from "@/lib/session"
import { useRequireAuth } from "@/lib/hooks"
import { cn } from "@/lib/utils"
import { useTranslation, type Language } from "@/src/i18n/useTranslation"

// Theme is the one preference the frontend can honour on its own, so it is
// the only one stored. Everything else needs a backend field that does not
// exist yet, and is shown as unavailable rather than as a working control.
const THEME_KEY = "sheild.theme"

type Theme = "dark" | "midnight"

export default function SettingsPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()
  const toast = useToast()
  const { t, language, setLanguage, languages, languageMeta } = useTranslation()

  const [theme, setTheme] = useState<Theme>("dark")
  const [loggingOut, setLoggingOut] = useState(false)
  const [devices, setDevices] = useState<KnownDevice[]>([])

  // Read once on mount: neither the device list nor the token's expiry changes
  // while this page is open.
  const thisDeviceId = getDeviceId()
  const session = inspectSession("user")

  useEffect(() => {
    setDevices(listDevices())
  }, [])

  useEffect(() => {
    const stored = localStorage.getItem(THEME_KEY)
    if (stored === "midnight" || stored === "dark") setTheme(stored)
  }, [])

  // Only ever called with "dark": Midnight isn't built yet and routes through
  // notifyMidnightComingSoon below instead of here.
  function applyTheme(next: Theme) {
    setTheme(next)
    localStorage.setItem(THEME_KEY, next)
    document.documentElement.dataset.sheildTheme = next
    toast.success(t("settings.themeSaved", { name: t("settings.themeAurora") }))
  }

  // Midnight is shown so people know it's on the way, but it isn't built yet:
  // clicking it must not change the active theme, only say so.
  function notifyMidnightComingSoon() {
    toast.success(t("settings.midnightComingSoon"))
  }

  function applyLanguage(next: Language) {
    if (next === language) return
    // Persistence and the <html lang> update happen inside the provider; this
    // only fires the confirmation. The toast is read in the NEW language, since
    // setLanguage re-renders synchronously before the toast is shown.
    setLanguage(next)
    toast.success(next === "hi" ? "भाषा हिन्दी पर सेट की गई" : "Language set to English")
  }

  function handleLogout() {
    setLoggingOut(true)
    secureLogout()
    navigate("/", { replace: true })
  }

  if (!ready) return <PageLoader />

  return (
    <div className="relative isolate min-h-screen overflow-x-hidden bg-background">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[32rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.3),transparent_60%)] blur-3xl" />
      </div>
      <Particles count={10} />

      <Sidebar />

      <main id="main" tabIndex={-1} className={`px-4 pb-14 pt-20 sm:px-6 lg:pt-8 ${SIDEBAR_WIDTH_CLASS}`}>
        <div className="mx-auto max-w-3xl">
          <header className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
              <SettingsIcon className="size-5 text-secondary" />
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                {t("settings.title")}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t("settings.subtitle")}
              </p>
            </div>
          </header>

          {/* Language — the switcher. Changing it re-renders the whole app in the
              chosen language immediately (no reload) and persists to
              localStorage, so the next visit opens in the same language. */}
          <Section
            icon={<Languages className="size-4" />}
            title={t("settings.language")}
            desc={t("settings.languageDesc")}
          >
            <div
              role="radiogroup"
              aria-label={t("settings.language")}
              className="grid gap-3 sm:grid-cols-2"
            >
              {languages.map((code) => {
                const active = language === code
                return (
                  <button
                    key={code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => applyLanguage(code)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all duration-200",
                      active
                        ? "border-secondary/60 bg-secondary/10 shadow-[0_0_24px_-10px_rgba(192,132,252,0.9)]"
                        : "border-border bg-input/25 hover:border-secondary/40",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-xl text-base font-semibold ring-1",
                        active
                          ? "bg-secondary/15 text-secondary ring-secondary/40"
                          : "bg-primary/10 text-muted-foreground ring-border",
                      )}
                    >
                      {code === "hi" ? "अ" : "A"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-foreground">
                        {languageMeta[code].nativeLabel}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {code === "hi"
                          ? t("settings.hindiNative")
                          : t("settings.englishNative")}
                      </span>
                    </span>
                    {active && <Check className="size-4 shrink-0 text-secondary" />}
                  </button>
                )
              })}
            </div>
          </Section>

          {/* Appearance — genuinely functional */}
          <Section
            icon={<Palette className="size-4" />}
            title={t("settings.appearance")}
            desc={t("settings.appearanceDesc")}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <ThemeOption
                active={theme === "dark"}
                onClick={() => applyTheme("dark")}
                name={t("settings.themeAurora")}
                desc={t("settings.themeAuroraDesc")}
                swatch="linear-gradient(120deg,#A855F7,#EC4899)"
              />
              <ThemeOption
                active={theme === "midnight"}
                onClick={notifyMidnightComingSoon}
                name={t("settings.themeMidnight")}
                desc={t("settings.themeMidnightDesc")}
                swatch="linear-gradient(120deg,#1e2650,#0b1026)"
                comingSoon
                comingSoonLabel={t("common.comingSoon")}
              />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {t("settings.themeNote")}
            </p>
          </Section>

          {/* Notifications */}
          <Section
            icon={<BellRing className="size-4" />}
            title={t("settings.notifications")}
            desc={t("settings.notificationsDesc")}
            comingSoon
            comingSoonLabel={t("common.comingSoon")}
          >
            <Pending label={t("settings.notifGuardianAlerts")} badge={t("common.notAvailable")} />
            <Pending label={t("settings.notifSosSound")} badge={t("common.notAvailable")} />
            <Pending label={t("settings.notifJourneyReminders")} badge={t("common.notAvailable")} />
          </Section>

          {/* Privacy */}
          <Section
            icon={<Lock className="size-4" />}
            title={t("settings.privacy")}
            desc={t("settings.privacyDesc")}
            comingSoon
            comingSoonLabel={t("common.comingSoon")}
          >
            <Pending label={t("settings.privacyHidePhone")} badge={t("common.notAvailable")} />
            <Pending label={t("settings.privacyHistoryVisibility")} badge={t("common.notAvailable")} />
          </Section>

          {/* Location */}
          <Section
            icon={<MapPin className="size-4" />}
            title={t("settings.location")}
            desc={t("settings.locationDesc")}
          >
            <div className="rounded-xl border border-border bg-input/25 p-4">
              <p className="text-sm font-medium text-foreground">
                {t("settings.liveLocationSharing")}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("settings.liveLocationBody")}
              </p>
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[0.7rem] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                <Check className="size-3" />
                {t("settings.activeDuringJourneys")}
              </p>
            </div>
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0 text-secondary" />
              {t("settings.browserPermissionNote")}
            </p>
          </Section>

          {/* Emergency preferences */}
          <Section
            icon={<Siren className="size-4" />}
            title={t("settings.emergencyPrefs")}
            desc={t("settings.emergencyPrefsDesc")}
            comingSoon
            comingSoonLabel={t("common.comingSoon")}
          >
            <Pending label={t("settings.emergencyAutoCall")} badge={t("common.notAvailable")} />
            <Pending label={t("settings.emergencyCountdown")} badge={t("common.notAvailable")} />
            <Pending label={t("settings.emergencyShareAudio")} badge={t("common.notAvailable")} />
          </Section>

          {/* Account */}
          <Section
            icon={<UserCog className="size-4" />}
            title={t("settings.account")}
            desc={t("settings.accountDesc")}
          >
            <div className="space-y-2.5">
              <ActionRow
                icon={<UserCog className="size-4" />}
                label={t("settings.editProfile")}
                desc={t("settings.editProfileDesc")}
                onClick={() => navigate("/profile")}
              />
              <ActionRow
                icon={<Users className="size-4" />}
                label={t("nav.guardianCircle")}
                desc={t("settings.guardianCircleDesc")}
                onClick={() => navigate("/guardian")}
              />
              <ActionRow
                icon={<LogOut className="size-4" />}
                label={loggingOut ? t("common.loggingOut") : t("common.logout")}
                desc={t("settings.logoutDesc")}
                onClick={handleLogout}
                danger
              />
            </div>

            <div className="mt-4 rounded-xl border border-border bg-input/25 p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Trash2 className="size-4" />
                {t("settings.deleteAccount")}
                <SoonBadge label={t("common.comingSoon")} />
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("settings.deleteAccountBody")}
              </p>
            </div>

            {user?.sheildId && (
              <p className="mt-4 text-center font-mono text-xs text-muted-foreground">
                {user.sheildId}
              </p>
            )}
          </Section>

          <Section
            icon={<Smartphone className="size-4" />}
            title={t("settings.devices")}
            desc={t("settings.devicesDesc")}
          >
            {/* Session lifetime, read from the token itself. It used to be
                discovered only when a request started failing. */}
            <div className="rounded-xl border border-border bg-input/25 p-4">
              <p className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-foreground">
                {t("settings.thisSession")}
                {session.expiringSoon && (
                  <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[0.65rem] font-semibold text-amber-300">
                    {t("settings.expiringSoon")}
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {session.expiresAt
                  ? t("settings.sessionExpiresAt", {
                      when: new Date(session.expiresAt).toLocaleString(language),
                    })
                  : t("settings.sessionNoExpiry")}
              </p>
              <p className="mt-2 text-[0.68rem] leading-relaxed text-muted-foreground">
                {t("settings.sessionSignOutNote")}
              </p>
            </div>

            <div className="mt-3 space-y-2">
              {devices.map((device) => (
                <div
                  key={device.id}
                  className="flex items-start gap-3 rounded-xl border border-border bg-input/25 p-3"
                >
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-secondary ring-1 ring-primary/40">
                    <Smartphone className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                      {device.name}
                      {device.id === thisDeviceId && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[0.62rem] font-semibold text-emerald-300">
                          {t("common.thisDevice")}
                        </span>
                      )}
                    </p>
                    <p className="text-[0.68rem] text-muted-foreground">
                      {device.role === "guardian"
                        ? t("settings.guardianAccount")
                        : t("settings.userAccount")}
                      {" · "}
                      {t("settings.firstUsed", {
                        date: new Date(device.firstSeen).toLocaleDateString(language),
                      })}
                    </p>
                  </div>
                  {device.id !== thisDeviceId && (
                    <button
                      type="button"
                      onClick={() => {
                        forgetDevice(device.id)
                        setDevices(listDevices())
                        toast.success(t("settings.deviceForgotten"))
                      }}
                      className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-[0.68rem] font-medium text-muted-foreground transition-colors hover:border-rose-500/40 hover:text-rose-200"
                    >
                      {t("common.forget")}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <p className="mt-3 text-[0.68rem] leading-relaxed text-muted-foreground">
              {t("settings.devicesNote")}
            </p>
          </Section>
        </div>
      </main>
    </div>
  )
}

function Section({
  icon,
  title,
  desc,
  children,
  comingSoon,
  comingSoonLabel,
}: {
  icon: React.ReactNode
  title: string
  desc: string
  children: React.ReactNode
  comingSoon?: boolean
  comingSoonLabel?: string
}) {
  return (
    <section className="mt-4 rounded-2xl glass p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <span className="text-secondary">{icon}</span>
          {title}
        </h2>
        {comingSoon && <SoonBadge label={comingSoonLabel} />}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function SoonBadge({ label }: { label?: string }) {
  return (
    <span className="rounded-full bg-secondary/15 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide text-secondary">
      {label ?? "Coming soon"}
    </span>
  )
}

// A preference with no backend field yet. Deliberately not a working switch:
// a toggle that silently forgets its value reads as a broken safety control.
function Pending({ label, badge }: { label: string; badge: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[0.65rem] font-medium text-muted-foreground">
        {badge}
      </span>
    </div>
  )
}

function ThemeOption({
  active,
  onClick,
  name,
  desc,
  swatch,
  comingSoon,
  comingSoonLabel,
}: {
  active: boolean
  onClick: () => void
  name: string
  desc: string
  swatch: string
  // Rendered but not yet selectable: the click still fires (so the caller
  // can explain why) but never counts as the chosen theme.
  comingSoon?: boolean
  comingSoonLabel?: string
}) {
  const selected = active && !comingSoon

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all duration-200",
        selected
          ? "border-secondary/60 bg-secondary/10 shadow-[0_0_24px_-10px_rgba(192,132,252,0.9)]"
          : comingSoon
            ? "border-border bg-input/25 opacity-75 cursor-not-allowed"
            : "border-border bg-input/25 hover:border-secondary/40",
      )}
    >
      <span
        className="size-10 shrink-0 rounded-xl ring-1 ring-white/10"
        style={{ background: swatch }}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="block text-sm font-medium text-foreground">{name}</span>
          {comingSoon && <SoonBadge label={comingSoonLabel} />}
        </span>
        <span className="block text-xs text-muted-foreground">{desc}</span>
      </span>
      {selected && <Check className="size-4 shrink-0 text-secondary" />}
    </button>
  )
}

function ActionRow({
  icon,
  label,
  desc,
  onClick,
  danger,
}: {
  icon: React.ReactNode
  label: string
  desc: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition-colors",
        danger
          ? "border-rose-500/30 bg-rose-500/5 hover:bg-rose-500/10"
          : "border-border bg-input/25 hover:bg-input/40",
      )}
    >
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          danger
            ? "bg-rose-500/15 text-rose-300"
            : "bg-primary/15 text-secondary ring-1 ring-primary/40",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block text-sm font-medium",
            danger ? "text-rose-200" : "text-foreground",
          )}
        >
          {label}
        </span>
        <span className="block text-xs text-muted-foreground">{desc}</span>
      </span>
    </button>
  )
}
