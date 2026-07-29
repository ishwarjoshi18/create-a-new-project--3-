// Focus management for overlays.
//
// A dialog that does not trap Tab lets a keyboard user wander into the page
// behind it, and one that does not restore focus on close drops them back at
// the top of the document. Both apply to every overlay in the app.

import { useEffect, useRef } from "react"

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",")

export function useFocusTrap<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!active) return

    // Remember what to hand focus back to when the overlay closes.
    restoreRef.current = document.activeElement as HTMLElement | null

    const node = ref.current
    if (!node) return

    // Move focus in, preferring the first real control over the container.
    const initial = node.querySelector<HTMLElement>(FOCUSABLE)
    ;(initial ?? node).focus({ preventScroll: true })

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab" || !node) return

      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
      if (!items.length) return

      const first = items[0]
      const last = items[items.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", onKeyDown)

    return () => {
      document.removeEventListener("keydown", onKeyDown)
      // Only restore if the trigger still exists. A trigger that unmounts
      // while the overlay is open (see the assistant's floating button) leaves
      // a detached node here, and focusing it silently drops focus to <body>.
      const previous = restoreRef.current
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [active])

  return ref
}

// Locks background scrolling while an overlay is open.
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = previous
    }
  }, [active])
}
