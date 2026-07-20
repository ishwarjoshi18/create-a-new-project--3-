// Compact contextual AI card.
//
// Draws from GET /api/ai/insights, the same endpoint the dashboard uses, and
// filters to the insight types that make sense on each screen. Renders nothing
// when the AI layer has nothing to say, so no screen ever shows a hollow
// "no insights" placeholder.

import { useMemo } from "react"
import { useNavigate } from "react-router-dom"
import {
  Sparkles,
  AlertTriangle,
  Lightbulb,
  TrendingUp,
  CheckCircle2,
  ArrowRight,
} from "lucide-react"

import { useAsync } from "@/lib/hooks"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import type { AiInsight } from "@/lib/types"

const TONE: Record<
  AiInsight["type"],
  { icon: React.ReactNode; ring: string; bg: string; text: string }
> = {
  warning: {
    icon: <AlertTriangle className="size-4" />,
    ring: "ring-amber-400/40",
    bg: "bg-amber-400/10",
    text: "text-amber-300",
  },
  suggestion: {
    icon: <Lightbulb className="size-4" />,
    ring: "ring-primary/40",
    bg: "bg-primary/12",
    text: "text-secondary",
  },
  positive: {
    icon: <CheckCircle2 className="size-4" />,
    ring: "ring-emerald-500/40",
    bg: "bg-emerald-500/10",
    text: "text-emerald-300",
  },
  pattern: {
    icon: <TrendingUp className="size-4" />,
    ring: "ring-secondary/40",
    bg: "bg-secondary/10",
    text: "text-secondary",
  },
}

export type AiCardContext = "journey" | "history" | "analytics" | "profile"

// Which insight types are worth surfacing on each screen.
const RELEVANT: Record<AiCardContext, AiInsight["type"][]> = {
  journey: ["warning", "suggestion"],
  history: ["pattern", "positive"],
  analytics: ["pattern", "positive", "suggestion"],
  profile: ["suggestion", "positive"],
}

const HEADING: Record<AiCardContext, string> = {
  journey: "Journey advice",
  history: "What your journeys show",
  analytics: "Your safety patterns",
  profile: "Suggestions for you",
}

export function AiCard({
  context,
  limit = 2,
  className,
}: {
  context: AiCardContext
  limit?: number
  className?: string
}) {
  const { data, loading, error } = useAsync(() => api.getInsights())

  const insights = useMemo(() => {
    const all = data?.insights ?? []
    const wanted = RELEVANT[context]
    const matched = all.filter((i) => wanted.includes(i.type))
    // Fall back to the highest-priority insights so the card still says
    // something useful when nothing matches the preferred types.
    const pool = matched.length ? matched : all
    return [...pool].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)).slice(0, limit)
  }, [data, context, limit])

  if (loading) {
    return (
      <div
        className={cn(
          "h-28 animate-pulse rounded-2xl border border-border bg-input/20",
          className,
        )}
      />
    )
  }

  // A failing or silent AI layer must never leave an empty box behind.
  if (error || !insights.length) return null

  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border border-primary/25 bg-[linear-gradient(135deg,rgba(168,85,247,0.10),rgba(236,72,153,0.05))] p-5",
        className,
      )}
    >
      <h2 className="flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
        <Sparkles className="size-3.5" />
        {HEADING[context]}
      </h2>

      <div className="mt-3 space-y-3">
        {insights.map((insight) => (
          <InsightRow key={`${insight.type}-${insight.title}`} insight={insight} />
        ))}
      </div>
    </section>
  )
}

function InsightRow({ insight }: { insight: AiInsight }) {
  const navigate = useNavigate()
  const tone = TONE[insight.type] ?? TONE.suggestion

  return (
    <div className="flex items-start gap-3">
      <span
        className={cn(
          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl ring-1",
          tone.bg,
          tone.ring,
          tone.text,
        )}
      >
        {tone.icon}
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{insight.title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          {insight.detail}
        </p>

        {insight.action?.href && (
          <button
            type="button"
            onClick={() => navigate(insight.action!.href)}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-secondary transition-colors hover:text-foreground"
          >
            {insight.action.label}
            <ArrowRight className="size-3" />
          </button>
        )}
      </div>
    </div>
  )
}
