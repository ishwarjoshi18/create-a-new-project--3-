// Incident Reporting (Module 4).
//
// Lazy-loaded: nothing here ships until someone opens the report form.
//
// Two things about this form are deliberate and worth stating.
//
// Location is required and defaults to the device's current position, because
// a report with no location cannot appear on the map and helps nobody. If GPS
// is unavailable the form says so and offers a manual retry rather than
// silently filing a report at (0, 0).
//
// The anonymity toggle is honest about what it does. It hides the reporter
// from other users; it does not hide them from the database. Saying so in the
// UI matters — a woman reporting harassment deserves to know exactly what is
// and is not concealed before she taps submit.

import { useEffect, useRef, useState } from "react"
import {
  AlertTriangle,
  Check,
  Crosshair,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Mic,
  Paperclip,
  Trash2,
  X,
} from "lucide-react"

import { api, toErrorMessage } from "@/lib/api"
import { getCurrentLocation } from "@/lib/geo"
import { INCIDENT_CATEGORY_LIST } from "@/lib/incidents"
import { cn } from "@/lib/utils"
import type {
  Incident,
  IncidentCategory,
  LocationPoint,
  UploadedMedia,
} from "@/lib/types"

import { ErrorState } from "./states"

// Mirrors ACCEPTED_MIMES in Server/constants/media.js. Used for the file
// picker's filter only — the server re-validates against the actual bytes, so
// this is convenience, not a control.
const ACCEPT =
  "image/jpeg,image/png,image/webp,audio/mpeg,audio/wav,audio/mp4,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a"

const MAX_FILES = 4

type Pending = {
  // Local id, so a row can be tracked before the server returns one.
  localId: string
  file: File
  progress: number
  media: UploadedMedia | null
  error: string
  duplicate: boolean
}

export function IncidentReportForm({
  // Attaches the report to a journey, so it appears in that journey's summary
  // and timeline. Omitted for a standalone report from the community map.
  journeyId,
  // Pre-fills the position (the map passes the pin the user dropped).
  initialLocation,
  onReported,
  onClose,
}: {
  journeyId?: string
  initialLocation?: LocationPoint | null
  onReported?: (incident: Incident) => void
  onClose: () => void
}) {
  const [category, setCategory] = useState<IncidentCategory | null>(null)
  const [description, setDescription] = useState("")
  const [anonymous, setAnonymous] = useState(false)

  const [location, setLocation] = useState<LocationPoint | null>(initialLocation ?? null)
  const [locating, setLocating] = useState(!initialLocation)
  const [locationError, setLocationError] = useState("")

  const [pending, setPending] = useState<Pending[]>([])
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)

  // ==========================================
  // Location
  // ==========================================

  async function locate() {
    setLocating(true)
    setLocationError("")

    try {
      const point = await getCurrentLocation()
      setLocation(point)
    } catch (err) {
      setLocationError(
        toErrorMessage(err) ||
          "Couldn't get your location. Enable location access and try again.",
      )
    } finally {
      setLocating(false)
    }
  }

  useEffect(() => {
    if (!initialLocation) void locate()
    // Runs once on mount; `locate` is stable enough for this one-shot use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Escape closes, matching every other overlay in the app.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  // ==========================================
  // Uploads
  // ==========================================
  //
  // Files upload immediately on selection, before the report is submitted.
  // That is deliberate: a photo can take thirty seconds on a phone connection,
  // and making the user wait for it AFTER pressing Submit — with a typed
  // description at risk — is the worst possible moment to fail. By the time
  // they submit, the media already exists and only its ids are sent.

  async function addFiles(files: FileList | null) {
    if (!files?.length) return

    const room = MAX_FILES - pending.length
    const chosen = Array.from(files).slice(0, Math.max(0, room))

    for (const file of chosen) {
      const localId = `${file.name}-${file.size}-${Date.now()}-${Math.random()}`

      setPending((prev) => [
        ...prev,
        { localId, file, progress: 0, media: null, error: "", duplicate: false },
      ])

      try {
        const { media, duplicate } = await api.uploadMedia(file, {
          onProgress: (percent) =>
            setPending((prev) =>
              prev.map((p) => (p.localId === localId ? { ...p, progress: percent } : p)),
            ),
        })

        setPending((prev) =>
          prev.map((p) =>
            p.localId === localId ? { ...p, media, duplicate, progress: 100 } : p,
          ),
        )

        // Audio duration comes from the browser, which decodes the file to
        // play it anyway. Best-effort: a missing duration is cosmetic.
        if (media.kind === "audio") void reportDuration(media._id, file)
      } catch (err) {
        setPending((prev) =>
          prev.map((p) =>
            p.localId === localId ? { ...p, error: toErrorMessage(err) } : p,
          ),
        )
      }
    }

    // Reset so re-selecting the same file fires a change event.
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  async function reportDuration(mediaId: string, file: File) {
    try {
      const url = URL.createObjectURL(file)
      const audio = new Audio()
      audio.preload = "metadata"
      audio.src = url

      await new Promise<void>((resolve, reject) => {
        audio.onloadedmetadata = () => resolve()
        audio.onerror = () => reject(new Error("metadata"))
        setTimeout(() => reject(new Error("timeout")), 8000)
      })

      URL.revokeObjectURL(url)

      if (Number.isFinite(audio.duration)) {
        await api.setMediaDuration(mediaId, audio.duration)
      }
    } catch {
      // A missing duration shows as "--:--" in the viewer. Not worth
      // surfacing, and never worth failing the report over.
    }
  }

  async function removePending(entry: Pending) {
    setPending((prev) => prev.filter((p) => p.localId !== entry.localId))

    // Only delete server-side if it was actually stored, and never if it was a
    // duplicate — that record may belong to an earlier report.
    if (entry.media && !entry.duplicate) {
      await api.deleteMedia(entry.media._id).catch(() => {})
    }
  }

  // ==========================================
  // Submit
  // ==========================================

  async function submit(event: React.FormEvent) {
    event.preventDefault()

    if (!category || !location) return

    setSubmitting(true)
    setError("")

    const media = pending
      .map((p) => p.media?._id)
      .filter((id): id is string => !!id)

    try {
      const { incident } = await api.reportIncident({
        category,
        description: description.trim(),
        latitude: location.latitude,
        longitude: location.longitude,
        address: location.address ?? "",
        anonymous,
        journeyId,
        media,
      })

      setDone(true)
      onReported?.(incident)

      // Left on screen briefly so the confirmation is actually seen.
      setTimeout(onClose, 1200)
    } catch (err) {
      setError(toErrorMessage(err))
      setSubmitting(false)
    }
  }

  // An upload still in flight blocks submission — sending the report now would
  // silently drop the photo the user is watching upload.
  const uploading = pending.some((p) => !p.media && !p.error)

  const canSubmit = !!category && !!location && !submitting && !done && !uploading

  if (done) {
    return (
      <Shell onClose={onClose} title="Report submitted">
        <div className="py-8 text-center">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-400/15 ring-1 ring-emerald-400/40">
            <Check className="size-7 text-emerald-300" />
          </span>
          <p className="mt-4 font-medium tracking-tight">Thank you for reporting</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Your report is now on the community map and will help others stay safe.
          </p>
        </div>
      </Shell>
    )
  }

  return (
    <Shell onClose={onClose} title="Report an incident">
      <form onSubmit={submit} className="space-y-5">
        {/* ---- Category ---- */}
        <fieldset>
          <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            What happened?
          </legend>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {INCIDENT_CATEGORY_LIST.map((entry) => {
              const active = category === entry.value
              return (
                <button
                  key={entry.value}
                  type="button"
                  onClick={() => setCategory(entry.value)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    active
                      ? "border-secondary/70 bg-secondary/15"
                      : "border-border bg-input/25 hover:border-secondary/40",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full ring-2 ring-white/20"
                      style={{ background: entry.color }}
                    />
                    <span className="text-sm font-medium tracking-tight">
                      {entry.label}
                    </span>
                  </span>
                  <span className="mt-1 block text-[0.68rem] leading-snug text-muted-foreground">
                    {entry.hint}
                  </span>
                </button>
              )
            })}
          </div>
        </fieldset>

        {/* ---- Description ---- */}
        <div>
          <label
            htmlFor="incident-description"
            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            Description <span className="font-normal normal-case">(optional)</span>
          </label>
          <textarea
            id="incident-description"
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 1000))}
            rows={3}
            placeholder="What did you see? Anything that would help someone else stay safe."
            className="mt-1.5 w-full resize-none rounded-xl border border-input bg-white/[0.03] px-3 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/60"
          />
          <p className="mt-1 text-right text-[0.65rem] text-muted-foreground">
            {description.length}/1000
          </p>
        </div>

        {/* ---- Location ---- */}
        <div className="rounded-xl border border-border bg-input/20 p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <MapPin className="size-3.5" />
                Location
              </p>

              {locating ? (
                <p className="mt-1.5 inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin text-secondary" />
                  Getting your location…
                </p>
              ) : location ? (
                <p className="mt-1.5 text-sm text-foreground">
                  {location.address || `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`}
                </p>
              ) : (
                <p className="mt-1.5 text-sm text-amber-300">
                  {locationError || "Location unavailable"}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void locate()}
              disabled={locating}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-input/40 px-2.5 py-1.5 text-xs font-medium text-secondary transition-colors hover:bg-input/60 disabled:opacity-50"
            >
              <Crosshair className="size-3.5" />
              {location ? "Update" : "Retry"}
            </button>
          </div>

          {!location && !locating && (
            <p className="mt-2 text-[0.68rem] leading-relaxed text-muted-foreground">
              A location is required — without it the report can&apos;t appear on the
              map for anyone else.
            </p>
          )}
        </div>

        {/* ---- Attachments ---- */}
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Photos or recordings{" "}
            <span className="font-normal normal-case">(optional)</span>
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            multiple
            onChange={(e) => void addFiles(e.target.files)}
            className="sr-only"
            id="incident-files"
          />

          <div className="mt-2 flex gap-2">
            <label
              htmlFor="incident-files"
              className={cn(
                "inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-input/20 px-4 py-3 text-xs font-medium text-secondary transition-colors hover:border-secondary/50 hover:bg-input/35",
                pending.length >= MAX_FILES && "pointer-events-none opacity-40",
              )}
            >
              <Paperclip className="size-3.5" />
              {pending.length >= MAX_FILES
                ? `Maximum ${MAX_FILES} files`
                : "Add photo or recording"}
            </label>
          </div>

          <p className="mt-1.5 text-[0.65rem] leading-relaxed text-muted-foreground">
            JPEG, PNG, WEBP, MP3, WAV or M4A. Up to {MAX_FILES} files, 8 MB per
            photo and 16 MB per recording.
          </p>

          {pending.length > 0 && (
            <ul className="mt-2.5 space-y-2">
              {pending.map((entry) => (
                <li
                  key={entry.localId}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-2.5",
                    entry.error
                      ? "border-rose-500/40 bg-rose-500/[0.08]"
                      : "border-border bg-input/25",
                  )}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 ring-1 ring-primary/40">
                    {entry.file.type.startsWith("audio") ? (
                      <Mic className="size-3.5 text-secondary" />
                    ) : (
                      <ImageIcon className="size-3.5 text-secondary" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-foreground">
                      {entry.file.name}
                    </p>

                    {entry.error ? (
                      <p className="mt-0.5 text-[0.65rem] leading-snug text-rose-300">
                        {entry.error}
                      </p>
                    ) : entry.media ? (
                      <p className="mt-0.5 text-[0.65rem] text-emerald-300">
                        {entry.duplicate ? "Already uploaded" : "Uploaded"}
                      </p>
                    ) : (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] transition-[width] duration-200"
                          style={{ width: `${entry.progress}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void removePending(entry)}
                    aria-label={`Remove ${entry.file.name}`}
                    className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-200"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ---- Anonymity ---- */}
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-input/20 p-3.5">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(e) => setAnonymous(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-[#A855F7]"
          />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-medium tracking-tight">
              <EyeOff className="size-3.5 text-secondary" />
              Report anonymously
            </span>
            <span className="mt-0.5 block text-[0.68rem] leading-relaxed text-muted-foreground">
              Your name won&apos;t be shown to anyone viewing this report. SHEild still
              records who filed it, so reports can be moderated if they&apos;re abused.
            </span>
          </span>
        </label>

        {error && <ErrorState message={error} />}

        {/* ---- Actions ---- */}
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-6px_rgba(168,85,247,0.8)] transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Submitting
              </>
            ) : uploading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Uploading files
              </>
            ) : (
              <>
                <AlertTriangle className="size-4" />
                Submit report
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50"
          >
            Cancel
          </button>
        </div>
      </form>
    </Shell>
  )
}

// ==========================================
// Overlay shell
// ==========================================

function Shell({
  title,
  children,
  onClose,
}: {
  title: string
  children: React.ReactNode
  onClose: () => void
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      // Leaflet's own stylesheet puts its zoom/attribution controls
      // (.leaflet-top/.leaflet-bottom) at z-index 1000 — the highest value it
      // ever sets — so any overlay that must sit above a Leaflet map (this
      // form opens over the Community Map) needs to clear that, not just the
      // rest of the app's ~60-200 modal band.
      className="fixed inset-0 z-[1200] flex items-end justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center"
    >
      <div className="my-auto w-full max-w-lg animate-pop-in rounded-2xl border border-border bg-[#0d1230]/98 p-5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95)]">
        <header className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>

        {children}
      </div>
    </div>
  )
}
