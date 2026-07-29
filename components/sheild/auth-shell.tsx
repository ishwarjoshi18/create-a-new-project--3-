import { Link } from "react-router-dom"
import type { ReactNode } from "react"
import { ShieldCheck } from "lucide-react"
import { Particles } from "./particles"

export function AuthShell({
  children,
  badge,
}: {
  children: ReactNode
  badge?: string
}) {
  return (
    <main id="main" tabIndex={-1} className="relative isolate flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background px-4 py-16">
      {/* Aurora gradients matching the landing page */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[40rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.4),transparent_60%)] blur-3xl" />
        <div
          className="absolute -right-40 top-10 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.32),transparent_60%)] blur-3xl"
          style={{ animationDelay: "4s" }}
        />
        <div
          className="absolute bottom-0 left-1/3 size-[32rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(192,132,252,0.28),transparent_60%)] blur-3xl"
          style={{ animationDelay: "8s" }}
        />
      </div>
      <Particles count={18} />

      <Link
        to="/"
        className="mb-8 flex items-center gap-2 transition-opacity hover:opacity-80"
      >
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
          <ShieldCheck className="size-5 text-secondary" />
        </span>
        <span className="text-lg font-semibold tracking-tight">
          SH<span className="text-secondary">E</span>ild
        </span>
      </Link>

      {badge && (
        <span className="mb-5 inline-flex items-center gap-2 rounded-full glass px-4 py-1.5 text-xs font-medium text-secondary">
          {badge}
        </span>
      )}

      {children}
    </main>
  )
}
