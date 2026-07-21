// Device telemetry for the navigation screen.
//
// Speed and heading come from the same geolocation watch that already powers
// tracking, so this adds no extra permission prompt. Battery and connection
// type are best-effort: they are unavailable in several browsers, and every
// consumer must handle null rather than showing a fabricated value.

import { useEffect, useRef, useState } from "react"

export type Telemetry = {
  // Metres per second, straight from the GPS fix. Null when the device does
  // not report it (common on desktop and on a stationary phone).
  speedMps: number | null
  // Degrees clockwise from north, when the device reports a course.
  heading: number | null
  accuracyMeters: number | null
  position: { lat: number; lng: number } | null
  updatedAt: number | null
  error: string | null
}

const EMPTY: Telemetry = {
  speedMps: null,
  heading: null,
  accuracyMeters: null,
  position: null,
  updatedAt: null,
  error: null,
}

// A continuous watch rather than repeated one-shot reads: it is what gives the
// browser enough consecutive fixes to report speed and heading at all.
export function useGeoTelemetry(enabled: boolean): Telemetry {
  const [state, setState] = useState<Telemetry>(EMPTY)
  // Derived speed fallback, from consecutive fixes.
  const lastRef = useRef<{ lat: number; lng: number; at: number } | null>(null)

  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !navigator.geolocation) {
      return
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, speed, heading, accuracy } = pos.coords
        const now = pos.timestamp || Date.now()

        // Some devices report speed as null; derive it from movement instead.
        let resolvedSpeed = typeof speed === "number" && speed >= 0 ? speed : null
        const previous = lastRef.current

        if (resolvedSpeed == null && previous) {
          const seconds = (now - previous.at) / 1000
          if (seconds > 0.5 && seconds < 60) {
            const R = 6371000
            const toRad = (d: number) => (d * Math.PI) / 180
            const dLat = toRad(latitude - previous.lat)
            const dLng = toRad(longitude - previous.lng)
            const h =
              Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(previous.lat)) *
                Math.cos(toRad(latitude)) *
                Math.sin(dLng / 2) ** 2
            const metres = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
            // Discard jumps that are clearly GPS scatter rather than travel.
            if (metres < 500) resolvedSpeed = metres / seconds
          }
        }

        lastRef.current = { lat: latitude, lng: longitude, at: now }

        setState({
          speedMps: resolvedSpeed,
          heading:
            typeof heading === "number" && !Number.isNaN(heading) ? heading : null,
          accuracyMeters: typeof accuracy === "number" ? accuracy : null,
          position: { lat: latitude, lng: longitude },
          updatedAt: now,
          error: null,
        })
      },
      (err) => {
        setState((prev) => ({
          ...prev,
          error:
            err.code === err.PERMISSION_DENIED
              ? "Location permission denied."
              : "Couldn't read your location.",
        }))
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    )

    return () => navigator.geolocation.clearWatch(id)
  }, [enabled])

  return state
}

// ==========================================
// Battery
// ==========================================

export type BatteryInfo = { level: number; charging: boolean } | null

type BatteryManagerLike = {
  level: number
  charging: boolean
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

// The Battery Status API is unavailable in Firefox and Safari, so this returns
// null there rather than guessing.
export function useBattery(): BatteryInfo {
  const [battery, setBattery] = useState<BatteryInfo>(null)

  useEffect(() => {
    const getBattery = (
      navigator as unknown as {
        getBattery?: () => Promise<BatteryManagerLike>
      }
    ).getBattery

    if (typeof getBattery !== "function") return

    let manager: BatteryManagerLike | null = null
    let cancelled = false

    const read = () => {
      if (manager && !cancelled) {
        setBattery({ level: manager.level, charging: manager.charging })
      }
    }

    getBattery
      .call(navigator)
      .then((m) => {
        if (cancelled) return
        manager = m
        read()
        m.addEventListener("levelchange", read)
        m.addEventListener("chargingchange", read)
      })
      .catch(() => {
        /* unsupported or blocked; stays null */
      })

    return () => {
      cancelled = true
      manager?.removeEventListener("levelchange", read)
      manager?.removeEventListener("chargingchange", read)
    }
  }, [])

  return battery
}

// ==========================================
// Network
// ==========================================

export type NetworkInfo = {
  online: boolean
  // "4g", "3g", "2g", "slow-2g" where the browser reports it.
  effectiveType: string | null
}

export function useNetwork(): NetworkInfo {
  const [info, setInfo] = useState<NetworkInfo>(() => ({
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    effectiveType: null,
  }))

  useEffect(() => {
    const connection = (
      navigator as unknown as { connection?: { effectiveType?: string; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void } }
    ).connection

    const read = () =>
      setInfo({
        online: navigator.onLine,
        effectiveType: connection?.effectiveType ?? null,
      })

    read()
    window.addEventListener("online", read)
    window.addEventListener("offline", read)
    connection?.addEventListener?.("change", read)

    return () => {
      window.removeEventListener("online", read)
      window.removeEventListener("offline", read)
      connection?.removeEventListener?.("change", read)
    }
  }, [])

  return info
}

export function formatBattery(battery: BatteryInfo): string {
  if (!battery) return "Unavailable"
  return `${Math.round(battery.level * 100)}%${battery.charging ? " · charging" : ""}`
}
