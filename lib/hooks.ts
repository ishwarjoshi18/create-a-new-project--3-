import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"

import { UNAUTHORIZED_EVENT, toErrorMessage } from "./api"
import { getUser, isAuthenticated } from "./auth"
import {
  inspectSession,
  recogniseDevice,
  saveRecoveryPoint,
  secureLogout,
} from "./session"
import type { User } from "./types"

// ==========================================
// Auth Guard
// ==========================================
//
// Replaces the getSession() check that every protected page repeated.
// Redirects to /login when there is no token.

export function useRequireAuth() {
  const navigate = useNavigate()
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  // True inside the last stretch before the token expires, so a page can offer
  // a graceful re-sign-in instead of failing a request mid-journey.
  const [expiringSoon, setExpiringSoon] = useState(false)

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { replace: true })
      return
    }

    // An expired token used to be discovered by watching a request fail. It is
    // now read locally first, so the session ends cleanly instead of leaving a
    // fully rendered page that 401s on every poll.
    const session = inspectSession("user")
    if (!session.valid) {
      secureLogout()
      navigate("/login", { replace: true })
      return
    }

    setExpiringSoon(session.expiringSoon)
    recogniseDevice("user")
    setUser(getUser())
    setReady(true)
  }, [navigate])

  // Re-check on return to the tab: a phone left in a pocket for hours is
  // exactly how a session expires unnoticed.
  useEffect(() => {
    if (!ready) return

    function check() {
      if (document.visibilityState !== "visible") return
      const session = inspectSession("user")
      if (!session.valid) {
        saveRecoveryPoint({ route: window.location.pathname })
        secureLogout()
        navigate("/login", { replace: true })
        return
      }
      setExpiringSoon(session.expiringSoon)
    }

    document.addEventListener("visibilitychange", check)
    const id = setInterval(check, 60000)
    return () => {
      document.removeEventListener("visibilitychange", check)
      clearInterval(id)
    }
  }, [ready, navigate])

  // The checks above still cannot catch a token the server rejects for another
  // reason, so the 401 event remains the backstop.
  useEffect(() => {
    function onUnauthorized(event: Event) {
      const role = (event as CustomEvent<{ role?: string }>).detail?.role
      if (role === "guardian") return
      saveRecoveryPoint({ route: window.location.pathname })
      navigate("/login", { replace: true })
    }

    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [navigate])

  return { user, ready, expiringSoon }
}

// ==========================================
// Async Data Loading
// ==========================================
//
// Standard { data, loading, error, reload } for any API call, so every page
// handles loading and failure the same way.

export function useAsync<T>(
  loader: () => Promise<T>,
  {
    enabled = true,
    // Values the loader reads that should re-run it when they change — a
    // filter, a time window, a selected id. Additive: every existing call site
    // omits it and keeps the previous "run once, then reload() by hand"
    // behaviour exactly.
    deps = [],
  }: { enabled?: boolean; deps?: unknown[] } = {},
) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)

  // Keeps the latest loader without making it a re-run trigger.
  const loaderRef = useRef(loader)
  loaderRef.current = loader

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const run = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await loaderRef.current()
      if (mountedRef.current) setData(result)
      return result
    } catch (err) {
      if (mountedRef.current) setError(toErrorMessage(err))
      return null
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  // Serialised rather than spread into the dependency array: React requires a
  // stable array size across renders, and a key is the only way to accept a
  // caller-supplied list without breaking that rule.
  const depKey = JSON.stringify(deps)

  useEffect(() => {
    if (!enabled) {
      setLoading(false)
      return
    }
    void run()
  }, [enabled, run, depKey])

  return { data, loading, error, reload: run, setData }
}

// ==========================================
// One-off Actions
// ==========================================
//
// For buttons: tracks pending state and surfaces a failure message without
// throwing into the render tree.

export function useAction<Args extends unknown[], T>(
  action: (...args: Args) => Promise<T>,
) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const actionRef = useRef(action)
  actionRef.current = action

  const run = useCallback(async (...args: Args): Promise<T | null> => {
    setPending(true)
    setError(null)
    try {
      return await actionRef.current(...args)
    } catch (err) {
      setError(toErrorMessage(err))
      return null
    } finally {
      setPending(false)
    }
  }, [])

  return { run, pending, error, setError }
}
