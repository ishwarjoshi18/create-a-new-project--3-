import type { ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { ArrowLeft, ShieldCheck } from "lucide-react"
import { Particles } from "./particles"
import { useTranslation } from "@/src/i18n/useTranslation"

export function AppPage({
  title,
  subtitle,
  icon,
  children,
}: {
  title: string
  subtitle?: string
  icon?: ReactNode
  children: ReactNode
}) {
  const navigate = useNavigate()
  const { t } = useTranslation()

  return (
    <main id="main" tabIndex={-1} className="relative isolate min-h-screen overflow-hidden bg-background px-4 py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.35),transparent_60%)] blur-3xl" />
        <div
          className="absolute -right-32 top-20 size-[30rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.28),transparent_60%)] blur-3xl"
          style={{ animationDelay: "5s" }}
        />
      </div>
      <Particles count={12} />

      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-2 rounded-full glass px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-primary/10"
          >
            <ArrowLeft className="size-4" />
            {t("nav.dashboard")}
          </button>
          <span className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <ShieldCheck className="size-4 text-secondary" />
            SH<span className="-mx-1 text-secondary">E</span>ild
          </span>
        </header>

        <div className="mt-8 flex items-center gap-3">
          {icon && (
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
              {icon}
            </span>
          )}
          <div>
            <h1 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1 text-pretty text-sm text-muted-foreground">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="mt-8">{children}</div>
      </div>
    </main>
  )
}
