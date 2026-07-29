// Bridges service worker notification clicks into the SPA router.
//
// When a background push is tapped, the service worker focuses an existing tab
// and posts { type: "sheild:notification-click", target } to it rather than
// navigating the window. This listens for that message and routes with
// react-router, so the app is not reloaded from scratch — which during an
// emergency would mean re-fetching the journey, re-acquiring GPS and losing
// the map, at the worst possible moment.
//
// Renders nothing. Mounted once, inside the Router.

import { useEffect } from "react"
import { useNavigate } from "react-router-dom"

type ClickMessage = {
  type?: string
  target?: string
}

export function PushNavigator() {
  const navigate = useNavigate()

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return

    function onMessage(event: MessageEvent<ClickMessage>) {
      if (event.data?.type !== "sheild:notification-click") return

      const target = event.data.target

      // Only in-app paths are followed. A push payload is attacker-influenced
      // in principle, and navigating to an absolute URL from one would be an
      // open redirect.
      if (typeof target !== "string" || !target.startsWith("/") || target.startsWith("//")) {
        return
      }

      navigate(target)
    }

    navigator.serviceWorker.addEventListener("message", onMessage)

    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage)
    }
  }, [navigate])

  return null
}
