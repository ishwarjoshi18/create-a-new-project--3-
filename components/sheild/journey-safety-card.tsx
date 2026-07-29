// Journey Safety Score.
//
// The headline number for a journey, with its own arithmetic attached. The
// factor list is not decoration: it is the audit trail for the score above it,
// and it shows the exact signed contribution of every input — including the
// ones that could not be measured, which are listed as unavailable rather than
// quietly omitted.
//
// Reads lib/journey-safety.ts and renders it. No scoring happens here.

import { memo } from "react"
import { Link } from "react-router-dom"
import {
  ChevronRight,
  Gauge,
  Lightbulb,
  MinusCircle,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  CircleHelp,
} from "lucide-react"

import {
  BAND_TONE,
  type JourneySafety,
  type SafetyFactor,
} from "@/lib/journey-safety"
import { cn } from "@/lib/utils"

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const SUGGESTION_TONE = {
  info: "border-secondary/35 bg-secondary/[0.08] text-secondary",
  warning: "border-amber-400/40 bg-amber-400/[0.08] text-amber-300",
  danger: "border-rose-500/45 bg-rose-500/[0.08] text-rose-300",
} as const

export const JourneySafetyCard = memo(function JourneySafetyCard({
  safety,
  className,
  compact = false,
}: {
  safety: JourneySafety
  className?: string
  compact?: boolean
}) {
  const tone = BAND_TONE[safety.band]
  const offset = CIRCUMFERENCE - (safety.score / 100) * CIRCUMFERENCE

  const top = safety.suggestions[0]
  const rest = safety.suggestions.slice(1, compact ? 2 : 4)

  return (
    <section
      aria-live="polite"
      className={cn(
        "rounded-2xl border p-4",
        safety.band === "red"
          ? "border-rose-500/45 bg-rose-500/[0.06]"
          : safety.band === "yellow"
            ? "border-amber-400/40 bg-amber-400/[0.05]"
            : "border-emerald-500/35 bg-emerald-500/[0.05]",
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
          <Gauge className="size-3.5" />
          Journey Safety Score
        </h2>
        <span
          className="text-[0.65rem] text-muted-foreground"
          title="How many of the ten inputs this rating could actually measure. An unavailable input lowers confidence, never the score."
        >
          {safety.confidence}% confidence
        </span>
      </header>

      <div className="mt-3 flex items-center gap-4">
        {/* Radial gauge. The number is repeated as text inside it, so it is
            readable to a screen reader and to anyone who cannot resolve the
            colour band. */}
        <div className="relative shrink-0">
          <svg
            width="104"
            height="104"
            viewBox="0 0 104 104"
            className="-rotate-90"
            role="img"
            aria-label={`Journey safety score ${safety.score} out of 100 — ${safety.label}`}
          >
            <circle
              cx="52"
              cy="52"
              r={RADIUS}
              fill="none"
              strokeWidth="8"
              className="stroke-muted/40"
            />
            <circle
              cx="52"
              cy="52"
              r={RADIUS}
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              stroke={tone.stroke}
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={offset}
              style={{
                transition: "stroke-dashoffset 900ms cubic-bezier(0.22,1,0.36,1)",
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={cn("text-3xl font-semibold tracking-tight", tone.text)}>
              {safety.score}
            </span>
            <span className="text-[0.6rem] text-muted-foreground">out of 100</span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ring-1",
              tone.bg,
              tone.text,
              tone.ring,
            )}
          >
            {safety.band === "green" ? (
              <ShieldCheck className="size-3.5" />
            ) : (
              <ShieldAlert className="size-3.5" />
            )}
            {safety.label}
          </span>

          <p className="mt-2 text-sm font-medium leading-snug text-foreground">
            {safety.headline}
          </p>

          {safety.nearby.total > 0 && (
            <p className="mt-1.5 text-[0.68rem] leading-relaxed text-muted-foreground">
              {safety.nearby.total} community report
              {safety.nearby.total === 1 ? "" : "s"} along this route
              {safety.nearby.crime > 0 && ` · ${safety.nearby.crime} safety`}
              {safety.nearby.lighting > 0 && ` · ${safety.nearby.lighting} lighting`}
            </p>
          )}
        </div>
      </div>

      {/* Top suggestion */}
      {top && (
        <div
          className={cn(
            "mt-3.5 flex items-start gap-2.5 rounded-xl border px-3 py-2.5",
            SUGGESTION_TONE[top.tone],
          )}
        >
          <Lightbulb className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted-foreground">
              AI suggestion
            </p>
            <p className="mt-0.5 text-sm font-medium leading-snug text-foreground">
              {top.text}
            </p>
            <p className="mt-1 text-[0.68rem] leading-relaxed text-muted-foreground">
              <span className="font-medium text-secondary">Why:</span> {top.why}
            </p>
          </div>
          {top.href && (
            <Link
              to={top.href}
              aria-label={`Open: ${top.text}`}
              className="mt-0.5 shrink-0 rounded-lg p-1 transition-colors hover:bg-white/[0.08]"
            >
              <ChevronRight className="size-4" />
            </Link>
          )}
        </div>
      )}

      {/* Further suggestions */}
      {rest.length > 0 && (
        <ul className="mt-2.5 space-y-1.5">
          {rest.map((suggestion) => (
            <li
              key={suggestion.id}
              className="flex items-start gap-2 text-xs text-muted-foreground"
            >
              <span className="mt-1.5 size-1 shrink-0 rounded-full bg-secondary" />
              <span className="min-w-0">
                {suggestion.href ? (
                  <Link
                    to={suggestion.href}
                    className="font-medium text-foreground transition-colors hover:text-secondary"
                  >
                    {suggestion.text}
                  </Link>
                ) : (
                  <span className="font-medium text-foreground">{suggestion.text}</span>
                )}
                <span className="mt-0.5 block text-[0.66rem] leading-relaxed">
                  {suggestion.why}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* The arithmetic */}
      <details className="group mt-3">
        <summary className="cursor-pointer list-none text-[0.65rem] font-medium text-secondary transition-colors hover:text-foreground">
          How this score was calculated ({safety.factors.length} factors)
        </summary>

        <ul className="mt-2 space-y-1.5">
          <li className="flex items-baseline justify-between gap-3 border-b border-border/50 pb-1.5 text-xs">
            <span className="font-medium text-foreground">Starting score</span>
            <span className="shrink-0 font-mono text-[0.7rem] text-muted-foreground">
              100
            </span>
          </li>

          {safety.factors.map((factor) => (
            <FactorRow key={factor.id} factor={factor} />
          ))}

          <li className="flex items-baseline justify-between gap-3 border-t border-border/50 pt-1.5 text-xs">
            <span className="font-semibold text-foreground">Final score</span>
            <span className={cn("shrink-0 font-mono text-[0.7rem] font-semibold", tone.text)}>
              {safety.score}
            </span>
          </li>
        </ul>

        <p className="mt-2 text-[0.62rem] leading-relaxed text-muted-foreground">
          Factors marked &ldquo;not measured&rdquo; had no data available and moved
          the score by nothing — they lower confidence instead. SHEild has no
          posted crime dataset; the incident figures above are reports filed by
          other travellers on the community map.
        </p>
      </details>
    </section>
  )
})

function FactorRow({ factor }: { factor: SafetyFactor }) {
  const positive = factor.delta > 0
  const neutral = factor.delta === 0

  return (
    <li className="flex items-start justify-between gap-3 text-xs">
      <span className="flex min-w-0 items-start gap-1.5">
        {!factor.measured ? (
          <CircleHelp className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
        ) : positive ? (
          <PlusCircle className="mt-0.5 size-3 shrink-0 text-emerald-400" />
        ) : neutral ? (
          <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/50" />
        ) : (
          <MinusCircle className="mt-0.5 size-3 shrink-0 text-rose-400" />
        )}
        <span className="min-w-0">
          <span className="font-medium text-foreground">{factor.label}</span>
          <span className="mt-0.5 block leading-relaxed text-muted-foreground">
            {factor.detail}
          </span>
        </span>
      </span>

      <span
        className={cn(
          "shrink-0 rounded-full px-1.5 py-px font-mono text-[0.62rem]",
          !factor.measured
            ? "bg-white/[0.05] text-muted-foreground"
            : positive
              ? "bg-emerald-500/12 text-emerald-300"
              : neutral
                ? "bg-white/[0.05] text-muted-foreground"
                : "bg-rose-500/12 text-rose-300",
        )}
      >
        {!factor.measured ? "n/a" : positive ? `+${factor.delta}` : factor.delta}
      </span>
    </li>
  )
}
