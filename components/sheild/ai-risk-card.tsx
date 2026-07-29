import {
  Brain,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  CloudRain,
  Clock,
  Lightbulb,
} from "lucide-react"
import { TravelModeIcon } from "./travel-mode"
import type { JourneyRiskAnalysis } from "@/lib/types"

// AI journey risk analysis card, using the app's existing glass styling.

const TONE = {
  Low: {
    text: "text-secondary",
    ring: "ring-secondary/50",
    bg: "bg-secondary/10",
    bar: "bg-[linear-gradient(90deg,#A855F7,#EC4899)]",
  },
  Medium: {
    text: "text-amber-300",
    ring: "ring-amber-400/50",
    bg: "bg-amber-400/10",
    bar: "bg-[linear-gradient(90deg,#FBBF24,#F97316)]",
  },
  High: {
    text: "text-rose-300",
    ring: "ring-rose-500/50",
    bg: "bg-rose-500/10",
    bar: "bg-[linear-gradient(90deg,#FB7185,#E11D48)]",
  },
} as const

export function AiRiskCard({ analysis }: { analysis: JourneyRiskAnalysis }) {
  const tone = TONE[analysis.riskLevel] ?? TONE.Medium

  return (
    <div className="rounded-2xl glass p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Brain className="size-4 text-secondary" />
          AI risk analysis
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${tone.bg} ${tone.text} ${tone.ring}`}
        >
          {analysis.riskLevel === "Low" ? (
            <ShieldCheck className="size-3.5" />
          ) : (
            <ShieldAlert className="size-3.5" />
          )}
          {analysis.riskLevel} risk
        </span>
      </div>

      <p className="mt-4 text-pretty font-medium tracking-tight">
        {analysis.headline}
      </p>

      {/* Risk score */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
          <span>Risk score</span>
          <span>
            {analysis.riskScore}/100 · {analysis.confidence}% confidence
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/40">
          <div
            className={`h-full rounded-full transition-all duration-700 ${tone.bar}`}
            style={{ width: `${Math.max(2, analysis.riskScore)}%` }}
          />
        </div>
      </div>

      {/* Context chips */}
      <div className="mt-4 flex flex-wrap gap-2">
        <Chip icon={<Clock className="size-3.5" />}>
          {analysis.context.timeOfDay} · {analysis.context.dayOfWeek}
        </Chip>
        {analysis.context.travelMode && (
          <Chip icon={<TravelModeIcon mode={analysis.context.travelMode} />}>
            {analysis.context.travelMode}
          </Chip>
        )}
        {analysis.weather && (
          <Chip icon={<CloudRain className="size-3.5" />}>
            {analysis.weather.description}
            {analysis.weather.temperatureC != null
              ? ` · ${Math.round(analysis.weather.temperatureC)}°C`
              : ""}
          </Chip>
        )}
      </div>

      {/* Why */}
      {analysis.reasons.length > 0 && (
        <section className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Why
          </h3>
          <ul className="mt-2 space-y-2">
            {analysis.reasons.map((reason) => (
              <li key={reason.label} className="flex items-start gap-2 text-sm">
                <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${tone.bg} ring-1 ${tone.ring}`} />
                <span>
                  <span className="font-medium text-foreground">
                    {reason.label}
                  </span>
                  <span className="text-muted-foreground"> — {reason.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Working in your favour */}
      {analysis.positives.length > 0 && (
        <section className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            In your favour
          </h3>
          <ul className="mt-2 space-y-1.5">
            {analysis.positives.map((p) => (
              <li key={p.label} className="flex items-start gap-2 text-sm text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-secondary" />
                {p.detail}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Recommendations */}
      {analysis.recommendations.length > 0 && (
        <section className="mt-5 rounded-xl border border-secondary/30 bg-secondary/5 p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-secondary">
            <Sparkles className="size-3.5" />
            Recommended precautions
          </h3>
          <ul className="mt-2.5 space-y-1.5">
            {analysis.recommendations.map((rec) => (
              <li key={rec} className="flex items-start gap-2 text-sm">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-secondary" />
                <span className="text-foreground">{rec}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Extra tips only appear when a language model added them */}
      {analysis.tips.length > 0 && (
        <section className="mt-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <Lightbulb className="size-3.5 text-secondary" />
            Safety tips
          </h3>
          <ul className="mt-2 space-y-1.5">
            {analysis.tips.map((tip) => (
              <li key={tip} className="text-sm text-muted-foreground">
                {tip}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-4 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        {analysis.meta.aiGenerated
          ? `Assessed from your journey history, guardians, time of day and live weather · enhanced by ${analysis.meta.provider}`
          : "Assessed from your journey history, guardians, time of day and live weather"}
      </p>
    </div>
  )
}

function Chip({
  icon,
  children,
}: {
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-secondary ring-1 ring-primary/40">
      {icon}
      {children}
    </span>
  )
}
