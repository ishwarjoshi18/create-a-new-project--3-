import { AlertCircle, RotateCw } from "lucide-react"

import { useTranslation } from "@/src/i18n/useTranslation"

// Shared loading / error / empty states.
// The markup mirrors what the pages already used, so the design is unchanged.

export function PageLoader() {
  const { t } = useTranslation()
  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-background">
      <div className="size-10 animate-spin rounded-full border-2 border-primary/30 border-t-secondary" />
      <span className="sr-only">{t("common.loading")}</span>
    </main>
  )
}

export function Spinner({ className = "size-4" }: { className?: string }) {
  return (
    <span
      className={`${className} animate-spin rounded-full border-2 border-secondary/40 border-t-secondary`}
    />
  )
}

// ==========================================
// Skeletons
// ==========================================
//
// Loading placeholders that occupy the SAME box as the content they stand in
// for. That is the whole job: a spinner in a zero-height container makes the
// page jump when data lands, and on a screen someone is reading while walking,
// a jump is a mis-tap.
//
// The shimmer is defined once in globals.css and stops entirely under
// prefers-reduced-motion, where a static block reads as "loading" just as well.

// Inline block used while a card's data is in flight.
export function CardSkeleton({ className = "h-32" }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t("states.loading")}
      className={`${className} w-full rounded-2xl glass shimmer`}
    />
  )
}

/** A single placeholder bar — a heading, a value, a stat. */
export function Skeleton({ className = "h-4 w-24" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block rounded-md bg-muted/40 shimmer ${className}`}
    />
  )
}

/**
 * A block of placeholder lines. The last one is short, because a paragraph's
 * final line is short — a stack of equal bars reads as a table, not as text.
 */
export function SkeletonText({
  lines = 3,
  className = "",
}: {
  lines?: number
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t("states.loading")}
      className={`space-y-2 ${className}`}
    >
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          className={`h-3 ${index === lines - 1 ? "w-2/5" : index % 2 ? "w-4/5" : "w-full"}`}
        />
      ))}
    </div>
  )
}

/** Placeholder rows for a list, sized to the real row height. */
export function SkeletonList({
  rows = 3,
  rowClassName = "h-16",
}: {
  rows?: number
  rowClassName?: string
}) {
  const { t } = useTranslation()
  return (
    <ul
      role="status"
      aria-busy="true"
      aria-label={t("states.loading")}
      className="space-y-2"
    >
      {Array.from({ length: rows }, (_, index) => (
        <li
          key={index}
          aria-hidden="true"
          className={`w-full rounded-xl border border-border bg-input/20 shimmer ${rowClassName}`}
        />
      ))}
    </ul>
  )
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  const { t } = useTranslation()
  // `message` is passed in by the caller — usually a normalised API error, which
  // is server-supplied text this layer cannot translate without a code map. The
  // chrome around it (the retry affordance) is translated; the message is shown
  // as received.
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-relaxed text-foreground">{message}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-secondary transition-colors hover:text-foreground"
          >
            <RotateCw className="size-3.5" />
            {t("common.retry")}
          </button>
        )}
      </div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  desc,
}: {
  icon?: React.ReactNode
  title: string
  desc?: string
}) {
  return (
    <div className="rounded-2xl glass p-8 text-center">
      {icon && (
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/40">
          {icon}
        </span>
      )}
      <p className="mt-4 font-medium tracking-tight">{title}</p>
      {desc && (
        <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
          {desc}
        </p>
      )}
    </div>
  )
}
