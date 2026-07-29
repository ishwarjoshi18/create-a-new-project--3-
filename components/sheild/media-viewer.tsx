// Incident Media Viewer (Module 2).
//
// Image gallery, audio player, download, fullscreen preview, durations,
// loading states and error handling. Lazy-loaded — nothing here ships until a
// report with media is opened.
//
// One thing here is a safety decision rather than a UI one: media whose scan
// status is not "clean" is labelled as unscanned rather than displayed as
// though it had been checked. With no scanner configured the backend honestly
// reports "pending", and hiding that would turn a missing control into a false
// assurance.

import { useCallback, useEffect, useRef, useState } from "react"
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  ShieldQuestion,
  Volume2,
  X,
} from "lucide-react"

import { cn } from "@/lib/utils"
import type { UploadedMedia } from "@/lib/types"

// ==========================================
// Helpers
// ==========================================

export function formatBytes(bytes: number): string {
  if (!bytes) return "—"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatClock(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return "--:--"
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  return `${minutes}:${String(total % 60).padStart(2, "0")}`
}

// Only "clean" is treated as scanned. Everything else — including the default
// "pending" — is surfaced, because a viewer deserves to know.
function scanWarning(item: UploadedMedia): string | null {
  switch (item.scanStatus) {
    case "clean":
      return null
    case "infected":
      return "This file was flagged as malicious and removed."
    case "error":
      return "This file could not be virus-scanned."
    case "skipped":
      return "This file was not virus-scanned."
    default:
      return "Not virus-scanned."
  }
}

// ==========================================
// Gallery
// ==========================================

export function MediaViewer({
  media,
  className,
}: {
  media: UploadedMedia[]
  className?: string
}) {
  const [lightbox, setLightbox] = useState<number | null>(null)

  const images = media.filter((m) => m.kind === "image")
  const audio = media.filter((m) => m.kind === "audio")

  if (!media.length) return null

  return (
    <div className={cn("space-y-3", className)}>
      {images.length > 0 && (
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
            <ImageIcon className="size-3.5" />
            {images.length} photo{images.length === 1 ? "" : "s"}
          </p>

          <div className="grid grid-cols-3 gap-2">
            {images.map((item, index) => (
              <ImageThumb
                key={item._id}
                item={item}
                onOpen={() => setLightbox(index)}
              />
            ))}
          </div>
        </div>
      )}

      {audio.length > 0 && (
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
            <Volume2 className="size-3.5" />
            {audio.length} recording{audio.length === 1 ? "" : "s"}
          </p>

          <div className="space-y-2">
            {audio.map((item) => (
              <AudioPlayer key={item._id} item={item} />
            ))}
          </div>
        </div>
      )}

      {lightbox !== null && images[lightbox] && (
        <Lightbox
          items={images}
          index={lightbox}
          onIndex={setLightbox}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  )
}

// ==========================================
// Image thumbnail
// ==========================================

function ImageThumb({
  item,
  onOpen,
}: {
  item: UploadedMedia
  onOpen: () => void
}) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")

  const warning = scanWarning(item)

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={state === "error"}
      className="group relative aspect-square overflow-hidden rounded-xl border border-border bg-input/30 transition-colors hover:border-secondary/50 disabled:cursor-not-allowed"
      aria-label={`Open photo${item.originalName ? `: ${item.originalName}` : ""}`}
    >
      {state === "loading" && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-4 animate-spin text-secondary" />
        </span>
      )}

      {state === "error" ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 text-center">
          <AlertTriangle className="size-4 text-amber-300" />
          <span className="text-[0.6rem] leading-tight text-muted-foreground">
            Couldn&apos;t load
          </span>
        </span>
      ) : (
        <img
          src={item.url}
          alt={item.originalName || "Incident photo"}
          loading="lazy"
          decoding="async"
          onLoad={() => setState("ready")}
          onError={() => setState("error")}
          className={cn(
            "size-full object-cover transition-all duration-300 group-hover:scale-105",
            state === "loading" && "opacity-0",
          )}
        />
      )}

      {warning && state !== "error" && (
        <span
          title={warning}
          className="absolute right-1 top-1 rounded-full bg-black/70 p-1 backdrop-blur-sm"
        >
          <ShieldQuestion className="size-3 text-amber-300" />
        </span>
      )}
    </button>
  )
}

// ==========================================
// Audio player
// ==========================================
//
// A custom transport rather than <audio controls>, so the duration the backend
// stored can be shown before playback starts and the control matches the rest
// of the app. The native element is still what decodes and plays.

function AudioPlayer({ item }: { item: UploadedMedia }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  // Falls back to the stored duration until metadata loads, so the row does
  // not show "--:--" for a file whose length is already known.
  const [duration, setDuration] = useState<number | null>(item.durationSeconds)
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle")

  const warning = scanWarning(item)

  const toggle = useCallback(() => {
    const element = audioRef.current
    if (!element) return

    if (playing) {
      element.pause()
      return
    }

    setState((s) => (s === "ready" ? s : "loading"))
    void element.play().catch(() => setState("error"))
  }, [playing])

  const seek = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const element = audioRef.current
    if (!element || !duration) return
    const next = (Number(event.target.value) / 100) * duration
    element.currentTime = next
    setCurrent(next)
  }, [duration])

  const progress = duration ? Math.min(100, (current / duration) * 100) : 0

  return (
    <div className="rounded-xl border border-border bg-input/25 p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          disabled={state === "error"}
          aria-label={playing ? "Pause recording" : "Play recording"}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/20 text-secondary ring-1 ring-primary/40 transition-colors hover:bg-primary/30 disabled:opacity-40"
        >
          {state === "loading" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : playing ? (
            <Pause className="size-4" />
          ) : (
            <Play className="size-4" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-medium text-foreground">
              {item.originalName || "Voice recording"}
            </p>
            <span className="shrink-0 font-mono text-[0.65rem] text-muted-foreground">
              {formatClock(current)} / {formatClock(duration)}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            value={progress}
            onChange={seek}
            disabled={!duration || state === "error"}
            aria-label="Seek"
            className="mt-1.5 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-[#A855F7] disabled:cursor-not-allowed"
          />

          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[0.6rem] text-muted-foreground">
              {formatBytes(item.size)}
            </span>

            <a
              href={item.url}
              download={item.originalName || undefined}
              className="inline-flex items-center gap-1 text-[0.6rem] font-medium text-secondary transition-colors hover:text-foreground"
            >
              <Download className="size-3" />
              Download
            </a>
          </div>
        </div>
      </div>

      {state === "error" && (
        <p className="mt-2 flex items-center gap-1.5 text-[0.65rem] text-amber-300">
          <AlertTriangle className="size-3" />
          This recording couldn&apos;t be played.
        </p>
      )}

      {warning && (
        <p className="mt-2 flex items-center gap-1.5 text-[0.6rem] text-muted-foreground">
          <ShieldQuestion className="size-3 text-amber-300" />
          {warning}
        </p>
      )}

      <audio
        ref={audioRef}
        src={item.url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const value = e.currentTarget.duration
          if (Number.isFinite(value)) setDuration(value)
          setState("ready")
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onPlay={() => {
          setPlaying(true)
          setState("ready")
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setCurrent(0)
        }}
        onError={() => setState("error")}
        className="hidden"
      />
    </div>
  )
}

// ==========================================
// Fullscreen preview
// ==========================================

function Lightbox({
  items,
  index,
  onIndex,
  onClose,
}: {
  items: UploadedMedia[]
  index: number
  onIndex: (next: number) => void
  onClose: () => void
}) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")

  const item = items[index]

  const go = useCallback(
    (delta: number) => {
      // Wraps, so arrowing past either end continues rather than dead-ends.
      const next = (index + delta + items.length) % items.length
      setState("loading")
      onIndex(next)
    },
    [index, items.length, onIndex],
  )

  // Escape closes; arrows navigate. A fullscreen overlay with no keyboard exit
  // traps anyone not using a mouse.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
      if (event.key === "ArrowRight") go(1)
      if (event.key === "ArrowLeft") go(-1)
    }

    document.addEventListener("keydown", onKey)

    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"

    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = previous
    }
  }, [go, onClose])

  if (!item) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo preview"
      className="fixed inset-0 z-[200] flex flex-col bg-black/92 backdrop-blur-sm"
    >
      <header className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-white">
            {item.originalName || "Incident photo"}
          </p>
          <p className="text-[0.68rem] text-white/60">
            {index + 1} of {items.length} · {formatBytes(item.size)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href={item.url}
            download={item.originalName || undefined}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
          >
            <Download className="size-3.5" />
            Download
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="rounded-lg border border-white/20 bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden px-4 pb-4">
        {state === "loading" && (
          <Loader2 className="absolute size-7 animate-spin text-white/70" />
        )}

        {state === "error" ? (
          <div className="text-center">
            <AlertTriangle className="mx-auto size-8 text-amber-300" />
            <p className="mt-2 text-sm text-white/80">This photo couldn&apos;t be loaded.</p>
          </div>
        ) : (
          <img
            src={item.url}
            alt={item.originalName || "Incident photo"}
            onLoad={() => setState("ready")}
            onError={() => setState("error")}
            className={cn(
              "max-h-full max-w-full rounded-lg object-contain transition-opacity duration-200",
              state === "loading" && "opacity-0",
            )}
          />
        )}

        {items.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous photo"
              className="absolute left-3 rounded-full border border-white/20 bg-black/50 p-2.5 text-white transition-colors hover:bg-black/70"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next photo"
              className="absolute right-3 rounded-full border border-white/20 bg-black/50 p-2.5 text-white transition-colors hover:bg-black/70"
            >
              <ChevronRight className="size-5" />
            </button>
          </>
        )}
      </div>

      {scanWarning(item) && (
        <p className="flex items-center justify-center gap-1.5 pb-4 text-[0.68rem] text-white/60">
          <ShieldQuestion className="size-3.5 text-amber-300" />
          {scanWarning(item)}
        </p>
      )}
    </div>
  )
}
