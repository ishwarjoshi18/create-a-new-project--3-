import { useNavigate } from "react-router-dom"
import {
  Sparkles,
  AlertTriangle,
  Lightbulb,
  TrendingUp,
  CheckCircle2,
  ChevronRight,
} from "lucide-react"
import { CardSkeleton } from "./states"
import type { AiInsight } from "@/lib/types"

// Dashboard AI insight card. Uses the app's existing glass styling.

const TYPE_STYLE = {
  warning: { icon: AlertTriangle, tone: "text-amber-300" },
  suggestion: { icon: Lightbulb, tone: "text-secondary" },
  positive: { icon: CheckCircle2, tone: "text-secondary" },
  pattern: { icon: TrendingUp, tone: "text-secondary" },
} as const

export function AiInsightsCard({
  insights,
  loading,
  error,
}: {
  insights: AiInsight[]
  loading: boolean
  error: string | null
}) {
  const navigate = useNavigate()

  if (loading) return <CardSkeleton className="h-56" />

  // Insights are a bonus, never a blocker — a failure stays quiet rather than
  // pushing an error banner onto the dashboard.
  if (error || !insights.length) return null

  return (
    <div className="rounded-2xl glass p-6">
      <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Sparkles className="size-4 text-secondary" />
        Safety insights
      </span>

      <div className="mt-4 space-y-3">
        {insights.map((insight) => {
          const style = TYPE_STYLE[insight.type] ?? TYPE_STYLE.suggestion
          const Icon = style.icon

          return (
            <div
              key={insight.title}
              className="flex items-start gap-3 rounded-xl border border-border/60 bg-input/20 p-3"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
                <Icon className={`size-4 ${style.tone}`} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium tracking-tight">
                  {insight.title}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {insight.detail}
                </p>
                {insight.action && (
                  <button
                    type="button"
                    onClick={() => navigate(insight.action!.href)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-secondary transition-colors hover:text-foreground"
                  >
                    {insight.action.label}
                    <ChevronRight className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
