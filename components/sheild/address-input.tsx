// Address field with suggestions.
//
// The backend exposes geocoding but no places-autocomplete endpoint, so
// suggestions come from two real sources rather than invented ones:
//   1. places the user has actually travelled to (journey history)
//   2. the geocoder's own match for what has been typed, debounced
//
// Nothing here is mock data — an empty suggestion list simply shows nothing.

import { useEffect, useRef, useState } from "react"
import { LocateFixed, MapPin, History, Search } from "lucide-react"

import { geocode } from "@/lib/geo"

const DEBOUNCE_MS = 600
const MIN_QUERY = 4

type Suggestion = {
  key: string
  label: string
  sub?: string
  source: "recent" | "geocode"
}

export function AddressInput({
  label,
  icon,
  value,
  onChange,
  placeholder,
  recents = [],
  disabled,
  onUseCurrentLocation,
  locating,
}: {
  label: string
  icon: React.ReactNode
  value: string
  onChange: (value: string) => void
  placeholder: string
  recents?: string[]
  disabled?: boolean
  onUseCurrentLocation?: () => void
  locating?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [geocoded, setGeocoded] = useState<Suggestion | null>(null)
  const [searching, setSearching] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  // Accepting a suggestion must not immediately re-query for the same text.
  const acceptedRef = useRef<string>("")

  useEffect(() => {
    const query = value.trim()

    if (query.length < MIN_QUERY || query === acceptedRef.current) {
      setGeocoded(null)
      setSearching(false)
      return
    }

    setSearching(true)
    let cancelled = false

    const timer = setTimeout(async () => {
      const point = await geocode(query)
      if (cancelled) return

      setGeocoded(
        point?.address
          ? {
              key: `geocode-${point.address}`,
              label: point.address,
              sub: `${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}`,
              source: "geocode",
            }
          : null,
      )
      setSearching(false)
    }, DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
      setSearching(false)
    }
  }, [value])

  // Click-away closes the suggestion list.
  useEffect(() => {
    if (!open) return
    function onDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  const query = value.trim().toLowerCase()
  const recentMatches: Suggestion[] = recents
    .filter((r) => r && (!query || r.toLowerCase().includes(query)))
    .slice(0, 4)
    .map((r) => ({ key: `recent-${r}`, label: r, source: "recent" as const }))

  const suggestions = [
    ...recentMatches,
    ...(geocoded && !recentMatches.some((r) => r.label === geocoded.label)
      ? [geocoded]
      : []),
  ]

  function accept(suggestion: Suggestion) {
    acceptedRef.current = suggestion.label
    onChange(suggestion.label)
    setGeocoded(null)
    setOpen(false)
  }

  return (
    <div ref={wrapRef} className="relative">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-foreground">
          {label}
        </span>
        <span className="flex items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5 transition-colors focus-within:border-secondary/60">
          {icon}
          <input
            value={value}
            onChange={(e) => {
              onChange(e.target.value)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            placeholder={placeholder}
            disabled={disabled}
            autoComplete="off"
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
          />
          {searching && (
            <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-secondary/40 border-t-secondary" />
          )}
          {onUseCurrentLocation && (
            <button
              type="button"
              onClick={onUseCurrentLocation}
              disabled={disabled || locating}
              aria-label="Use my current location"
              className="flex shrink-0 items-center justify-center rounded-lg p-1 text-secondary transition-colors hover:bg-secondary/15 disabled:opacity-60"
            >
              {locating ? (
                <span className="size-4 animate-spin rounded-full border-2 border-secondary/40 border-t-secondary" />
              ) : (
                <LocateFixed className="size-4" />
              )}
            </button>
          )}
        </span>
      </label>

      {open && suggestions.length > 0 && (
        <ul className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-[#121838]/98 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] backdrop-blur-xl">
          {suggestions.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => accept(s)}
                className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.06]"
              >
                <span className="mt-0.5 shrink-0 text-secondary">
                  {s.source === "recent" ? (
                    <History className="size-4" />
                  ) : (
                    <Search className="size-4" />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm text-foreground">
                    {s.label}
                  </span>
                  <span className="block truncate text-[0.7rem] text-muted-foreground">
                    {s.source === "recent" ? "Recent destination" : s.sub}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export { MapPin }
