import { Link, useNavigate } from "react-router-dom"
import { Compass, ArrowLeft, ShieldCheck } from "lucide-react"

import { Particles } from "@/components/sheild/particles"
import { isAuthenticated } from "@/lib/auth"
import { useTranslation } from "@/src/i18n/useTranslation"

export default function NotFoundPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const home = isAuthenticated() ? "/dashboard" : "/"

  return (
    <main id="main" tabIndex={-1} className="relative isolate flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background px-4 py-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[32rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.32),transparent_60%)] blur-3xl" />
        <div
          className="absolute -right-24 bottom-0 size-[26rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.26),transparent_60%)] blur-3xl"
          style={{ animationDelay: "5s" }}
        />
      </div>
      <Particles count={14} />

      <div className="w-full max-w-md rounded-[1.75rem] glass p-8 text-center shadow-[0_20px_70px_-30px_rgba(168,85,247,0.7)]">
        <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
          <Compass className="size-8 text-secondary" />
        </span>

        <p className="mt-5 font-mono text-5xl font-semibold tracking-tight text-secondary">
          404
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">
          {t("notFound.title")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("notFound.body")}
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          <Link
            to={home}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-semibold text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02]"
          >
            <ShieldCheck className="size-4" />
            {isAuthenticated() ? t("notFound.backToDashboard") : t("notFound.backToSheild")}
          </Link>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            <ArrowLeft className="size-4" />
            {t("notFound.goBack")}
          </button>
        </div>
      </div>
    </main>
  )
}
