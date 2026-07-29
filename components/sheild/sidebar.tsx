// Premium left navigation rail for the authenticated app.
//
// Fixed rail on large screens, off-canvas drawer on mobile. Purely a
// navigation surface: it reads the current route to mark the active item and
// owns the log-out action so individual pages no longer repeat it.

import { useEffect, useMemo, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  ShieldCheck,
  LayoutDashboard,
  Navigation,
  Radar,
  Users,
  History,
  BarChart3,
  UserCog,
  Siren,
  LogOut,
  Menu,
  X,
  SlidersHorizontal,
  Bell,
  ShieldAlert,
  Gavel,
} from "lucide-react"

import { NotificationInbox } from "@/components/sheild/notification-inbox"
import { api } from "@/lib/api"
import { getUser } from "@/lib/auth"
import { secureLogout } from "@/lib/session"
import { cn } from "@/lib/utils"
import { useTranslation } from "@/src/i18n/useTranslation"

// Labels are stored as translation keys rather than finished strings, so the
// rail re-labels itself the instant the language changes — the structure is
// static, only the resolved text moves.
type NavItem = {
  labelKey: string
  href: string
  icon: React.ReactNode
}

type NavGroup = {
  labelKey: string
  items: NavItem[]
}

const GROUPS: NavGroup[] = [
  {
    labelKey: "nav.groupOverview",
    items: [
      {
        labelKey: "nav.dashboard",
        href: "/dashboard",
        icon: <LayoutDashboard className="size-[1.15rem]" />,
      },
      {
        labelKey: "nav.startJourney",
        href: "/start-journey",
        icon: <Navigation className="size-[1.15rem]" />,
      },
      {
        labelKey: "nav.liveTracking",
        href: "/live-tracking",
        icon: <Radar className="size-[1.15rem]" />,
      },
    ],
  },
  {
    labelKey: "nav.groupProtection",
    items: [
      {
        labelKey: "nav.guardianCircle",
        href: "/guardian",
        icon: <Users className="size-[1.15rem]" />,
      },
      {
        // The durable, server-backed feed. Distinct from the bell above, which
        // shows this session's live alerts.
        labelKey: "nav.notifications",
        href: "/notifications",
        icon: <Bell className="size-[1.15rem]" />,
      },
      {
        labelKey: "nav.communityMap",
        href: "/community-map",
        icon: <ShieldAlert className="size-[1.15rem]" />,
      },
    ],
  },
  {
    labelKey: "nav.groupInsights",
    items: [
      {
        labelKey: "nav.journeyHistory",
        href: "/history",
        icon: <History className="size-[1.15rem]" />,
      },
      {
        labelKey: "nav.analytics",
        href: "/analytics",
        icon: <BarChart3 className="size-[1.15rem]" />,
      },
      {
        labelKey: "nav.settings",
        href: "/settings",
        icon: <SlidersHorizontal className="size-[1.15rem]" />,
      },
    ],
  },
]

// Shown only to accounts holding moderation privilege.
//
// This is presentation, NOT a security control — every /api/admin/* endpoint
// re-checks privilege against the database on each request, so a user who
// navigates to /admin directly gets a "no access" state rather than a
// dashboard. Hiding the link just avoids offering a door that will not open.
const ADMIN_ITEM: NavItem = {
  labelKey: "nav.moderation",
  href: "/admin",
  icon: <Gavel className="size-[1.15rem]" />,
}

export const SIDEBAR_WIDTH_CLASS = "lg:pl-[17.5rem]"

export function Sidebar() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const { t } = useTranslation()

  // Whether to show the moderation link. Probed once per mount against
  // /api/admin/meta, which 403s for a non-admin. A failure simply hides the
  // link — the endpoints behind it enforce access regardless.
  const [isAdmin, setIsAdmin] = useState(false)

  useEffect(() => {
    let cancelled = false

    api
      .getAdminMeta()
      .then(() => {
        if (!cancelled) setIsAdmin(true)
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const groups = useMemo(
    () =>
      isAdmin
        ? GROUPS.map((group) =>
            group.labelKey === "nav.groupInsights"
              ? { ...group, items: [...group.items, ADMIN_ITEM] }
              : group,
          )
        : GROUPS,
    [isAdmin],
  )

  // Any navigation closes the mobile drawer.
  useEffect(() => {
    setOpen(false)
  }, [location.pathname])

  // Escape closes the drawer, and the page behind it must not scroll.
  useEffect(() => {
    if (!open) return

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }

    document.addEventListener("keydown", onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"

    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = previous
    }
  }, [open])

  return (
    <>
      {/* Mobile trigger */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("nav.openNav")}
        className="fixed left-4 top-4 z-40 flex size-11 items-center justify-center rounded-2xl glass text-foreground shadow-[0_8px_30px_-12px_rgba(168,85,247,0.9)] transition-transform active:scale-95 lg:hidden"
      >
        <Menu className="size-5" />
      </button>

      {/* Notification bell. The rail is a drawer on mobile, so the bell is
          pinned to the viewport there rather than hidden behind it. */}
      <div className="fixed right-4 top-4 z-40 lg:hidden">
        <NotificationInbox />
      </div>

      {/* Mobile overlay */}
      {open && (
        <button
          type="button"
          aria-label={t("nav.closeNav")}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-background/70 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        aria-label="Main navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[17.5rem] flex-col border-r border-border/70 bg-[#0d1230]/95 backdrop-blur-2xl transition-transform duration-300 ease-out lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        {/* Brand glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 -top-16 size-56 rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.35),transparent_65%)] blur-2xl"
        />

        <SidebarHeader onClose={() => setOpen(false)} />

        <nav className="relative flex-1 overflow-y-auto px-4 pb-4">
          {groups.map((group) => (
            <div key={group.labelKey} className="mt-6 first:mt-2">
              <p className="px-3 pb-2 text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
                {t(group.labelKey)}
              </p>
              <ul className="space-y-1">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <SidebarLink
                      item={item}
                      active={location.pathname === item.href}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <EmergencyButton />
        </nav>

        <SidebarFooter />
      </aside>
    </>
  )
}

function SidebarHeader({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="relative flex items-center justify-between px-5 pb-2 pt-6">
      <Link to="/dashboard" className="flex items-center gap-2.5">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_24px_-6px_rgba(168,85,247,0.95)]">
          <ShieldCheck className="size-5 text-white" />
        </span>
        <span className="text-xl font-semibold tracking-tight">
          SH<span className="text-secondary">E</span>ild
        </span>
      </Link>

      <NotificationInbox align="left" className="hidden lg:block" />

      <button
        type="button"
        onClick={onClose}
        aria-label={t("nav.closeNav")}
        className="flex size-9 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-input/40 hover:text-foreground lg:hidden"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

function SidebarLink({ item, active }: { item: NavItem; active: boolean }) {
  const { t } = useTranslation()
  return (
    <Link
      to={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200",
        active
          ? "bg-[linear-gradient(120deg,rgba(168,85,247,0.28),rgba(236,72,153,0.18))] text-foreground shadow-[0_0_24px_-10px_rgba(168,85,247,0.9)] ring-1 ring-primary/40"
          : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
      )}
    >
      {/* Active edge marker */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-full bg-[linear-gradient(180deg,#C084FC,#EC4899)] transition-opacity duration-200",
          active ? "opacity-100" : "opacity-0",
        )}
      />
      <span
        className={cn(
          "transition-colors duration-200",
          active
            ? "text-secondary"
            : "text-muted-foreground group-hover:text-secondary",
        )}
      >
        {item.icon}
      </span>
      {t(item.labelKey)}
    </Link>
  )
}

function EmergencyButton() {
  const { t } = useTranslation()
  return (
    <Link
      to="/sos"
      className="group mt-7 flex items-center gap-3 rounded-2xl border border-rose-500/30 bg-[linear-gradient(120deg,rgba(244,63,94,0.22),rgba(236,72,153,0.12))] px-3.5 py-3 transition-all duration-200 hover:border-rose-500/60 hover:shadow-[0_0_28px_-8px_rgba(244,63,94,0.85)]"
    >
      <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 ring-1 ring-rose-500/40">
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse-ring rounded-xl bg-rose-500/30"
        />
        <Siren className="relative size-4.5 text-rose-300" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-rose-100">
          {t("nav.emergencySOS")}
        </span>
        <span className="block text-[0.7rem] text-rose-200/60">
          {t("nav.alertGuardians")}
        </span>
      </span>
    </Link>
  )
}

function SidebarFooter() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [loggingOut, setLoggingOut] = useState(false)
  const user = getUser()

  const name = user?.fullName ?? t("nav.defaultUser")
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("")

  function handleLogout() {
    setLoggingOut(true)
    // Clears both sessions, the live socket, the notification feed and every
    // session-scoped key — not just the two auth entries.
    secureLogout()
    navigate("/", { replace: true })
  }

  return (
    <div className="relative border-t border-border/70 p-4">
      <Link
        to="/profile"
        className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-white/[0.05]"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#A855F7,#EC4899)] text-sm font-semibold text-white">
          {initials || "S"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">
            {name}
          </span>
          <span className="flex items-center gap-1 text-[0.7rem] text-muted-foreground">
            <UserCog className="size-3" />
            {t("common.viewProfile")}
          </span>
        </span>
      </Link>

      <button
        type="button"
        onClick={handleLogout}
        disabled={loggingOut}
        className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-60"
      >
        {loggingOut ? (
          <span className="size-[1.15rem] animate-spin rounded-full border-2 border-rose-300/40 border-t-rose-300" />
        ) : (
          <LogOut className="size-[1.15rem]" />
        )}
        {loggingOut ? t("common.loggingOut") : t("common.logout")}
      </button>
    </div>
  )
}
