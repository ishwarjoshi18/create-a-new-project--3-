// Automatic rerouting.
//
// The routes stored on a Journey are all computed from the ORIGINAL origin, so
// once a traveller leaves the planned line none of them describes how to get
// from where she actually is to where she is going. Every "off route" banner
// before this could only say *that* she had deviated; it could not offer a way
// back.
//
// This closes that: a sustained deviation asks the backend for fresh directions
// from the live position, and the navigation screen switches to the new
// geometry. It is deliberately conservative, because a Directions call with
// alternatives is billed and this fires from a GPS loop:
//
//   * a deviation must persist for CONFIRM_MS before anything is requested, so
//     one scattered urban fix never triggers a reroute
//   * REROUTE_COOLDOWN_MS must pass between reroutes, so walking parallel to
//     the route down a service road does not recompute every few seconds
//   * MAX_AUTO_REROUTES caps the number of automatic attempts per journey;
//     past that the traveller can still ask for one by hand, but the app stops
//     spending money on its own
//
// The reroute is client-side only. Nothing is written back to the Journey, so
// the record a guardian is watching — and the route the journey was safety
// scored against — is never rewritten behind their back. The UI states plainly
// that navigation has switched to a recalculated route.

import { useCallback, useEffect, useRef, useState } from "react"

import { api, toErrorMessage } from "./api"
import type { LocationPoint, RouteOption } from "./types"

// A deviation must hold for this long before a reroute is requested.
export const CONFIRM_MS = 12000
// How often the deviation watch checks. Fine enough that the confirmation
// window above is accurate to a few seconds, coarse enough to be free.
const WATCH_TICK_MS = 3000
// Minimum gap between two reroutes.
export const REROUTE_COOLDOWN_MS = 90000
// Automatic attempts allowed per journey. Manual requests are not counted.
export const MAX_AUTO_REROUTES = 4

export type RerouteStatus =
  | "idle"
  // Off route, but the deviation has not been held long enough to act on.
  | "confirming"
  | "rerouting"
  | "rerouted"
  | "failed"
  // The server has no Maps key, so no route can be computed. Stated rather
  // than shown as a failure the user could retry their way out of.
  | "unavailable"

export type RerouteState = {
  status: RerouteStatus
  // The recalculated route currently being navigated, if any.
  route: RouteOption | null
  // Every alternative the recalculation returned, so the route list can offer
  // them the same way it offers the journey's original set.
  alternatives: RouteOption[]
  // When the current route was recalculated.
  at: number | null
  // How many times this journey has been rerouted, automatic and manual.
  count: number
  error: string
  // False once MAX_AUTO_REROUTES is spent — the manual button stays live.
  autoAvailable: boolean
}

const IDLE: RerouteState = {
  status: "idle",
  route: null,
  alternatives: [],
  at: null,
  count: 0,
  error: "",
  autoAvailable: true,
}

export type RerouteInput = {
  journeyId: string | undefined
  // Live position. Null while no fix has been produced.
  position: { lat: number; lng: number } | null
  destination: LocationPoint | null | undefined
  // From computeNavState / step matching. Drives the confirmation window.
  offRoute: boolean
  // Suspends rerouting entirely. Used during an emergency: an SOS is not the
  // moment to change which line the map is drawing under her.
  enabled: boolean
}

/**
 * Watches for a sustained deviation and recalculates the route.
 *
 * Returns the state plus `reroute()` for a manual request and `dismiss()` to
 * drop back to the journey's own route.
 */
export function useReroute({
  journeyId,
  position,
  destination,
  offRoute,
  enabled,
}: RerouteInput) {
  const [state, setState] = useState<RerouteState>(IDLE)

  // Latest values, read inside timers without re-arming them on every fix.
  const positionRef = useRef(position)
  positionRef.current = position
  const destinationRef = useRef(destination)
  destinationRef.current = destination

  const lastRerouteAtRef = useRef(0)
  const autoCountRef = useRef(0)
  const inFlightRef = useRef(false)
  // Guards a state update after the journey has changed or the screen unmounted.
  const activeJourneyRef = useRef(journeyId)
  activeJourneyRef.current = journeyId

  // A new journey starts from a clean slate: counters, cooldown and any route
  // recalculated for the previous one.
  useEffect(() => {
    setState(IDLE)
    lastRerouteAtRef.current = 0
    autoCountRef.current = 0
    inFlightRef.current = false
  }, [journeyId])

  const run = useCallback(
    async ({ automatic }: { automatic: boolean }) => {
      const journey = activeJourneyRef.current
      const from = positionRef.current
      const to = destinationRef.current

      if (!journey || !from || !to) return
      if (to.latitude == null || to.longitude == null) return
      if (inFlightRef.current) return

      inFlightRef.current = true
      setState((prev) => ({ ...prev, status: "rerouting", error: "" }))

      try {
        const { routes, mapsConfigured } = await api.getDirections({
          originLat: from.lat,
          originLng: from.lng,
          destLat: to.latitude,
          destLng: to.longitude,
        })

        // The journey changed under us mid-request; the answer is for a route
        // nobody is navigating any more.
        if (activeJourneyRef.current !== journey) return

        if (!mapsConfigured) {
          setState((prev) => ({
            ...prev,
            status: "unavailable",
            error:
              "Rerouting is unavailable — the server has no maps key configured.",
          }))
          return
        }

        const usable = routes.filter((route) => route.polyline)

        if (!usable.length) {
          setState((prev) => ({
            ...prev,
            status: "failed",
            error: "No route back could be found from your current position.",
          }))
          return
        }

        lastRerouteAtRef.current = Date.now()
        if (automatic) autoCountRef.current += 1

        setState((prev) => ({
          status: "rerouted",
          route: usable[0],
          alternatives: usable,
          at: lastRerouteAtRef.current,
          count: prev.count + 1,
          error: "",
          autoAvailable: autoCountRef.current < MAX_AUTO_REROUTES,
        }))
      } catch (error) {
        if (activeJourneyRef.current !== journey) return
        setState((prev) => ({
          ...prev,
          status: "failed",
          error: toErrorMessage(error),
        }))
      } finally {
        inFlightRef.current = false
      }
    },
    [],
  )

  // ---- Automatic trigger --------------------------------------------------
  //
  // Armed only while the deviation is continuous. Coming back onto the route
  // clears the clock, so a brief GPS excursion costs nothing.
  //
  // The watch is a single interval reading `offRoute` through a ref, rather
  // than an effect keyed on `offRoute` itself. That is deliberate: the caller
  // computes deviation against whichever route is currently being navigated —
  // including one this hook produced — so the value can arrive a render late.
  // A ref plus a fixed tick makes the confirmation window depend on wall-clock
  // time rather than on React's render schedule, which is the only way it can
  // honestly claim to be "12 seconds off route".

  const offRouteRef = useRef(offRoute)
  offRouteRef.current = offRoute
  const deviatingSinceRef = useRef<number | null>(null)

  useEffect(() => {
    if (!enabled || !journeyId) {
      deviatingSinceRef.current = null
      return
    }

    const tick = () => {
      if (!offRouteRef.current) {
        deviatingSinceRef.current = null
        // Back on the line. Drop the "confirming" state, but keep any route
        // already recalculated — she is most likely following it.
        setState((prev) =>
          prev.status === "confirming"
            ? { ...prev, status: prev.route ? "rerouted" : "idle" }
            : prev,
        )
        return
      }

      if (inFlightRef.current) return

      if (autoCountRef.current >= MAX_AUTO_REROUTES) {
        setState((prev) => (prev.autoAvailable ? { ...prev, autoAvailable: false } : prev))
        return
      }

      const at = Date.now()

      if (lastRerouteAtRef.current && at - lastRerouteAtRef.current < REROUTE_COOLDOWN_MS) {
        return
      }

      if (deviatingSinceRef.current == null) {
        deviatingSinceRef.current = at
        setState((prev) => (prev.status === "confirming" ? prev : { ...prev, status: "confirming" }))
        return
      }

      if (at - deviatingSinceRef.current < CONFIRM_MS) return

      deviatingSinceRef.current = null
      void run({ automatic: true })
    }

    const id = setInterval(tick, WATCH_TICK_MS)
    return () => clearInterval(id)
  }, [enabled, journeyId, run])

  const reroute = useCallback(() => void run({ automatic: false }), [run])

  const dismiss = useCallback(() => {
    setState((prev) => ({ ...IDLE, count: prev.count, autoAvailable: prev.autoAvailable }))
  }, [])

  return { ...state, reroute, dismiss }
}
