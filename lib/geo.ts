// Location helpers.
//
// The backend requires numeric coordinates for a journey, but the UI collects
// plain text. Geocoding goes through /api/maps on our own backend, which
// proxies Google Maps — that keeps GOOGLE_MAPS_API_KEY server-side instead of
// shipping it to the browser where it could be extracted.

import { api } from "./api"
import type { LocationPoint } from "./types"

export class LocationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "LocationError"
  }
}

// ==========================================
// Browser Geolocation
// ==========================================

function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new LocationError("Location isn't supported on this device."))
      return
    }

    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      const message =
        error.code === error.PERMISSION_DENIED
          ? "Location permission denied. Allow location access, or type your starting point."
          : error.code === error.TIMEOUT
            ? "Getting your location took too long. Please try again."
            : "Couldn't determine your location. Please type your starting point."
      reject(new LocationError(message))
    }, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 60000,
    })
  })
}

// ==========================================
// Geocoding
// ==========================================

// Text -> coordinates via Google Geocoding. Returns null when not found.
export async function geocode(query: string): Promise<LocationPoint | null> {
  const trimmed = query.trim()
  if (!trimmed) return null

  try {
    const { location } = await api.geocode(trimmed)
    return location
  } catch {
    return null
  }
}

// Coordinates -> readable address. Falls back to the raw coordinates.
export async function reverseGeocode(
  latitude: number,
  longitude: number,
): Promise<string> {
  try {
    const { location } = await api.reverseGeocode(latitude, longitude)
    return location.address || formatCoords(latitude, longitude)
  } catch {
    return formatCoords(latitude, longitude)
  }
}

function formatCoords(latitude: number, longitude: number) {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
}

// Current device location, resolved to a named place where possible.
export async function getCurrentLocation(): Promise<LocationPoint> {
  const position = await currentPosition()
  const { latitude, longitude } = position.coords

  return {
    latitude,
    longitude,
    address: await reverseGeocode(latitude, longitude),
  }
}

// Resolves whatever the user typed into a usable point. Prefers the device
// location when the field is blank or explicitly "current location".
export async function resolveLocation(
  input: string,
  { allowDeviceFallback = false } = {},
): Promise<LocationPoint> {
  const trimmed = input.trim()

  const wantsDevice =
    !trimmed || /^(current|my)\s+location$/i.test(trimmed)

  if (wantsDevice && allowDeviceFallback) {
    return getCurrentLocation()
  }

  const geocoded = await geocode(trimmed)

  if (!geocoded) {
    throw new LocationError(
      `Couldn't find "${trimmed}". Try a more specific place, e.g. "Hauz Khas, Delhi".`,
    )
  }

  return geocoded
}

// ==========================================
// Formatting
// ==========================================

// Great-circle distance in metres. Used to show how far a nearby place is
// from the journey start, which the API does not provide directly.
export function distanceBetween(
  from: { latitude: number; longitude: number },
  to: { latitude: number | null; longitude: number | null },
): number | null {
  if (to.latitude == null || to.longitude == null) return null

  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180

  const dLat = toRad(to.latitude - from.latitude)
  const dLng = toRad(to.longitude - from.longitude)

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) *
      Math.cos(toRad(to.latitude)) *
      Math.sin(dLng / 2) ** 2

  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

export function formatDistance(meters: number): string {
  if (!meters) return "—"
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

export function formatDuration(seconds: number): string {
  if (!seconds) return "—"
  if (seconds < 60) return `${Math.round(seconds)}s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m`
}
