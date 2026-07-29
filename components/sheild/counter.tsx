// Animated number.
//
// Counts up to its value once, then tracks changes instantly. Uses
// requestAnimationFrame rather than a timer so it stays in step with paint,
// and respects prefers-reduced-motion by rendering the final value directly.

import { useEffect, useRef, useState } from "react"

const DURATION_MS = 900

export function Counter({
  value,
  suffix = "",
  className,
}: {
  value: number
  suffix?: string
  className?: string
}) {
  const [display, setDisplay] = useState(value)
  const fromRef = useRef(value)
  const frameRef = useRef<number | null>(null)
  const startedRef = useRef(false)

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

    // Animate the first reveal; later updates land immediately so a live
    // figure never lags behind the data it represents.
    if (reduced || startedRef.current) {
      setDisplay(value)
      fromRef.current = value
      startedRef.current = true
      return
    }

    startedRef.current = true
    const from = fromRef.current
    const delta = value - from
    if (delta === 0) return

    const start = performance.now()

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / DURATION_MS)
      // easeOutCubic
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(Math.round(from + delta * eased))

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick)
      } else {
        fromRef.current = value
      }
    }

    frameRef.current = requestAnimationFrame(tick)

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [value])

  return (
    <span className={className}>
      {display}
      {suffix}
    </span>
  )
}
