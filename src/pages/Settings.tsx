import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Settings as SettingsIcon,
  BellRing,
  Lock,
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

// Theme is the one preference the frontend can honour on its own, so it is
// the only one stored. Everything else needs a backend field that does not
// exist yet, and is shown as unavailable rather than as a working control.
const THEME_KEY = "sheild.theme"

type Theme = "dark" | "midnight"

export default function SettingsPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()
  const toast = useToast()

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

  function applyTheme(next: Theme) {
    setTheme(next)
    localStorage.setItem(THEME_KEY, next)
    document.documentElement.dataset.sheildTheme = next
    toast.success(`Theme set to ${next === "dark" ? "Aurora" : "Midnight"}`)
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
                Settings
              </h1>
              <p className="text-sm text-muted-foreground">
                Preferences for your SHEild account.
              </p>
            </div>
          </header>

          {/* Appearance — genuinely functional */}
          <Section
            icon={<Palette className="size-4" />}
            title="Appearance"
            desc="Choose how SHEild looks on this device."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <ThemeOption
                active={theme === "dark"}
                onClick={() => applyTheme("dark")}
                name="Aurora"
                desc="Purple and pink gradients"
                swatch="linear-gradient(120deg,#A855F7,#EC4899)"
              />
              <ThemeOption
                active={theme === "midnight"}
                onClick={() => applyTheme("midnight")}
                name="Midnight"
                desc="Deeper, lower contrast"
                swatch="linear-gradient(120deg,#1e2650,#0b1026)"
              />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Saved on this device. SHEild is designed dark-first for night-time
              visibility, so a light theme isn&apos;t offered.
            </p>
          </Section>

          {/* Notifications */}
          <Section
            icon={<BellRing className="size-4" />}
            title="Notifications"
            desc="How your guardians and you are alerted."
            comingSoon
          >
            <Pending label="Guardian alert notifications" />
            <Pending label="SOS vibration and sound" />
            <Pending label="Journey reminder nudges" />
          </Section>

          {/* Privacy */}
          <Section
            icon={<Lock className="size-4" />}
            title="Privacy"
            desc="Who can see your information."
            comingSoon
          >
            <Pending label="Hide phone number from guardians" />
            <Pending label="Journey history visibility" />
          </Section>

          {/* Location */}
          <Section
            icon={<MapPin className="size-4" />}
            title="Location"
            desc="How your position is shared during a journey."
          >
            <div className="rounded-xl border border-border bg-input/25 p-4">
              <p className="text-sm font-medium text-foreground">
                Live location sharing
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Your location is shared with your guardian circle only while a
                journey is active, and pushed every 30 seconds. It stops the
                moment you confirm safe arrival. This is core to how SHEild
                protects you, so it can&apos;t be switched off mid-journey — end
                the journey instead.
              </p>
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[0.7rem] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                <Check className="size-3" />
                Active during journeys only
              </p>
            </div>
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0 text-secondary" />
              Browser location permission is controlled in your browser
              settings, not here.
            </p>
          </Section>

          {/* Emergency preferences */}
          <Section
            icon={<Siren className="size-4" />}
            title="Emergency preferences"
            desc="What happens when you trigger an SOS."
            comingSoon
          >
            <Pending label="Auto-call primary guardian" />
            <Pending label="Countdown before alert is sent" />
            <Pending label="Share audio recording with guardians" />
          </Section>

          {/* Account */}
          <Section
            icon={<UserCog className="size-4" />}
            title="Account"
            desc="Manage your SHEild account."
          >
            <div className="space-y-2.5">
              <ActionRow
                icon={<UserCog className="size-4" />}
                label="Edit profile details"
                desc="Name, email and phone number"
                onClick={() => navigate("/profile")}
              />
              <ActionRow
                icon={<Users className="size-4" />}
                label="Guardian circle"
                desc="Add or remove trusted contacts"
                onClick={() => navigate("/guardian")}
              />
              <ActionRow
                icon={<LogOut className="size-4" />}
                label={loggingOut ? "Signing out…" : "Log out"}
                desc="Sign out on this device"
                onClick={handleLogout}
                danger
              />
            </div>

            <div className="mt-4 rounded-xl border border-border bg-input/25 p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Trash2 className="size-4" />
                Delete account
                <SoonBadge />
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Account deletion isn&apos;t available yet. Contact support if you
                need your data removed.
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
            title="Devices & session"
            desc="Where you're signed in, and how long this session lasts."
          >
            {/* Session lifetime, read from the token itself. It used to be
                discovered only when a request started failing. */}
            <div className="rounded-xl border border-border bg-input/25 p-4">
              <p className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-foreground">
                This session
                {session.expiringSoon && (
                  <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[0.65rem] font-semibold text-amber-300">
                    Expiring soon
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {session.expiresAt
                  ? `Signs out automatically ${new Date(session.expiresAt).toLocaleString()}.`
                  : "This token carries no expiry claim, so the server decides when it ends."}
              </p>
              <p className="mt-2 text-[0.68rem] leading-relaxed text-muted-foreground">
                Signing out clears this device completely. It cannot revoke a
                token already copied off it — that needs a server-side session
                store, which SHEild does not have yet.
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
                          This device
                        </span>
                      )}
                    </p>
                    <p className="text-[0.68rem] text-muted-foreground">
                      {device.role === "guardian" ? "Guardian account" : "User account"}
                      {" · first used "}
                      {new Date(device.firstSeen).toLocaleDateString()}
                    </p>
                  </div>
                  {device.id !== thisDeviceId && (
                    <button
                      type="button"
                      onClick={() => {
                        forgetDevice(device.id)
                        setDevices(listDevices())
                        toast.success("Device forgotten")
                      }}
                      className="shrink-0 rounded-lg border border-border px-2.5 py-1.5 text-[0.68rem] font-medium text-muted-foreground transition-colors hover:border-rose-500/40 hover:text-rose-200"
                    >
                      Forget
                    </button>
                  )}
                </div>
              ))}
            </div>

            <p className="mt-3 text-[0.68rem] leading-relaxed text-muted-foreground">
              Devices are recognised by a random id stored in this browser, not
              by fingerprinting. Clearing your browser data makes it look like a
              new device, and this list is local to it.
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
}: {
  icon: React.ReactNode
  title: string
  desc: string
  children: React.ReactNode
  comingSoon?: boolean
}) {
  return (
    <section className="mt-4 rounded-2xl glass p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <span className="text-secondary">{icon}</span>
          {title}
        </h2>
        {comingSoon && <SoonBadge />}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function SoonBadge() {
  return (
    <span className="rounded-full bg-secondary/15 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide text-secondary">
      Coming soon
    </span>
  )
}

// A preference with no backend field yet. Deliberately not a working switch:
// a toggle that silently forgets its value reads as a broken safety control.
function Pending({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[0.65rem] font-medium text-muted-foreground">
        Not yet available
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
}: {
  active: boolean
  onClick: () => void
  name: string
  desc: string
  swatch: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all duration-200",
        active
          ? "border-secondary/60 bg-secondary/10 shadow-[0_0_24px_-10px_rgba(192,132,252,0.9)]"
          : "border-border bg-input/25 hover:border-secondary/40",
      )}
    >
      <span
        className="size-10 shrink-0 rounded-xl ring-1 ring-white/10"
        style={{ background: swatch }}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{name}</span>
        <span className="block text-xs text-muted-foreground">{desc}</span>
      </span>
      {active && <Check className="size-4 shrink-0 text-secondary" />}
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
