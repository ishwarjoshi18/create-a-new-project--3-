// Predictive AI panel.
//
// Shows the four things a safety rating has to show to be trusted: the current
// risk, how confident the engine is, why it decided that, and what to do next.
// The reasoning list is not decoration — it is the audit trail for the number
// above it.

import { Brain, ChevronRight, ShieldAlert, Sparkles } from "lucide-react"
import { Link } from "react-router-dom"

import { RISK_TONE, type RiskAssessment } from "@/lib/predictive"
import { cn } from "@/lib/utils"

export function PredictiveRiskCard({
  assessment,
  className,
  compact = false,
}: {
  assessment: RiskAssessment
  className?: string
  compact?: boolean
}) {
  const tone = RISK_TONE[assessment.level]
  const top = assessment.recommendations[0]

  return (
    <section
      className={cn(
        "rounded-2xl border p-4",
        assessment.level === "CRITICAL"
          ? "border-rose-500/45 bg-rose-500/[0.07]"
          : "border-primary/30 bg-primary/[0.07]",
        className,
      )}
      aria-live="polite"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
          <Brain className="size-3.5" />
          Predictive safety AI
        </p>
        <span className="text-[0.65rem] text-muted-foreground">
          {assessment.confidence}% confidence
        </span>
      </header>

      {/* Current risk */}
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
            Current risk
          </p>
          <p className={cn("text-2xl font-semibold tracking-tight", tone.text)}>
            {assessment.level}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
            Score
          </p>
          <p className="font-mono text-lg font-semibold tracking-tight text-foreground">
            {assessment.score}
            <span className="text-xs text-muted-foreground">/100</span>
          </p>
        </div>
      </div>

      {/* Risk meter */}
      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-muted/40">
        <div
          className={cn("h-full rounded-full transition-all duration-700", tone.bar)}
          style={{ width: `${Math.max(4, assessment.score)}%` }}
        />
      </div>

      <p className="mt-2.5 text-sm font-medium leading-snug text-foreground">
        {assessment.headline}
      </p>

      {/* Confidence */}
      <div className="mt-3 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted/40">
          <div
            className="h-full rounded-full bg-secondary/70 transition-all duration-700"
            style={{ width: `${assessment.confidence}%` }}
          />
        </div>
        <span className="shrink-0 text-[0.65rem] text-muted-foreground">
          Confidence
        </span>
      </div>

      {/* Recommended action */}
      {top && (
        <div
          className={cn(
            "mt-3 flex items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1",
            tone.bg,
            tone.ring,
          )}
        >
          <ShieldAlert className={cn("mt-0.5 size-4 shrink-0", tone.text)} />
          <div className="min-w-0 flex-1">
            <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted-foreground">
              Recommended action
            </p>
            <p className="mt-0.5 text-sm font-medium leading-snug text-foreground">
              {assessment.action}
            </p>
            {/* Every recommendation names the signal that produced it. A
                safety instruction whose origin cannot be stated is
                indistinguishable from a guess. */}
            {top.why && (
              <p className="mt-1 text-[0.68rem] leading-relaxed text-muted-foreground">
                <span className="font-medium text-secondary">Why:</span> {top.why}
              </p>
            )}
          </div>
          {top.href && (
            <Link
              to={top.href}
              aria-label="Open recommended action"
              className="mt-0.5 shrink-0 rounded-lg p-1 text-secondary transition-colors hover:bg-white/[0.08]"
            >
              <ChevronRight className="size-4" />
            </Link>
          )}
        </div>
      )}

      {/* Further recommendations */}
      {!compact && assessment.recommendations.length > 1 && (
        <ul className="mt-3 space-y-2">
          {assessment.recommendations.slice(1, 4).map((recommendation) => (
            <li
              key={recommendation.id}
              className="flex items-start gap-2 text-xs text-muted-foreground"
            >
              <Sparkles className="mt-0.5 size-3 shrink-0 text-secondary" />
              <span className="min-w-0">
                {recommendation.href ? (
                  <Link
                    to={recommendation.href}
                    className="text-foreground transition-colors hover:text-secondary"
                  >
                    {recommendation.text}
                  </Link>
                ) : (
                  <span className="text-foreground">{recommendation.text}</span>
                )}
                {recommendation.why && (
                  <span className="mt-0.5 block text-[0.66rem] leading-relaxed">
                    {recommendation.why}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* Reasoning */}
      {assessment.reasoning.length > 0 && (
        <details className="mt-3 group">
          <summary className="cursor-pointer list-none text-[0.65rem] font-medium text-secondary transition-colors hover:text-foreground">
            Why this rating? ({assessment.reasoning.length} signal
            {assessment.reasoning.length === 1 ? "" : "s"})
          </summary>
          <ul className="mt-2 space-y-1.5">
            {assessment.reasoning.map((signal) => (
              <li key={signal.id} className="flex items-start gap-2 text-xs">
                <span className="mt-1 size-1 shrink-0 rounded-full bg-secondary" />
                <span className="min-w-0">
                  <span className="font-medium text-foreground">
                    {signal.label}
                  </span>
                  <span className="ml-1.5 rounded-full bg-white/[0.07] px-1.5 py-px font-mono text-[0.6rem] text-muted-foreground">
                    +{signal.weight}
                  </span>
                  <span className="mt-0.5 block leading-relaxed text-muted-foreground">
                    {signal.detail}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
