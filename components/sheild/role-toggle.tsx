// User / Guardian switch shown on every authentication screen.
//
// SHEild has two genuinely separate account types with separate tokens, so
// the choice belongs at the top of the auth flow rather than buried in a link.

import { useNavigate } from "react-router-dom"
import { ShieldCheck, HeartHandshake } from "lucide-react"

import { cn } from "@/lib/utils"
import { useTranslation } from "@/src/i18n/useTranslation"

export type AuthRole = "user" | "guardian"

export function RoleToggle({
  role,
  mode,
}: {
  role: AuthRole
  // Keeps the user on the same step when switching sides.
  mode: "login" | "signup"
}) {
  const navigate = useNavigate()
  const { t } = useTranslation()

  const options: {
    value: AuthRole
    label: string
    hint: string
    icon: React.ReactNode
    href: string
  }[] = [
    {
      value: "user",
      label: t("roleToggle.user"),
      hint: t("roleToggle.userHint"),
      icon: <ShieldCheck className="size-4" />,
      href: mode === "login" ? "/login" : "/signup",
    },
    {
      value: "guardian",
      label: t("roleToggle.guardian"),
      hint: t("roleToggle.guardianHint"),
      icon: <HeartHandshake className="size-4" />,
      href: mode === "login" ? "/guardian/login" : "/guardian/signup",
    },
  ]

  return (
    <div
      role="tablist"
      aria-label={t("roleToggle.accountType")}
      className="grid grid-cols-2 gap-1.5 rounded-2xl glass p-1.5"
    >
      {options.map((option) => {
        const active = option.value === role
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => !active && navigate(option.href)}
            className={cn(
              "group relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-2.5 text-center transition-all duration-300",
              active
                ? "bg-[linear-gradient(120deg,#A855F7,#EC4899)] text-white shadow-[0_0_24px_-8px_rgba(168,85,247,0.95)]"
                : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
            )}
          >
            <span className="flex items-center gap-1.5 text-[0.8rem] font-semibold">
              {option.icon}
              {option.label}
            </span>
            <span
              className={cn(
                "text-[0.65rem] leading-tight",
                active ? "text-white/80" : "text-muted-foreground/70",
              )}
            >
              {option.hint}
            </span>
          </button>
        )
      })}
    </div>
  )
}

// Shown once an account exists, so the person can note their ID.
export function IdCallout({
  id,
  label,
  caption,
}: {
  id: string
  label: string
  caption: string
}) {
  return (
    <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4 text-center">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-secondary">
        {label}
      </p>
      <p className="mt-2 select-all font-mono text-2xl font-semibold tracking-tight text-foreground">
        {id}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {caption}
      </p>
    </div>
  )
}
