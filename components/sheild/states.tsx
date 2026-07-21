import { AlertCircle, RotateCw } from "lucide-react"

// Shared loading / error / empty states.
// The markup mirrors what the pages already used, so the design is unchanged.

export function PageLoader() {
  return (
    <main id="main" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-background">
      <div className="size-10 animate-spin rounded-full border-2 border-primary/30 border-t-secondary" />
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

// Inline block used while a card's data is in flight.
export function CardSkeleton({ className = "h-32" }: { className?: string }) {
  return <div className={`${className} w-full animate-pulse rounded-2xl glass`} />
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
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
            Try again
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
