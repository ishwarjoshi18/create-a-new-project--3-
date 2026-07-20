import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"

import { UNAUTHORIZED_EVENT, toErrorMessage } from "./api"
import { getUser, isAuthenticated } from "./auth"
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

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { replace: true })
      return
    }
    setUser(getUser())
    setReady(true)
  }, [navigate])

  // The mount check above cannot catch a token that expires mid-session, so
  // also react to the server rejecting it.
  useEffect(() => {
    function onUnauthorized(event: Event) {
      const role = (event as CustomEvent<{ role?: string }>).detail?.role
      if (role === "guardian") return
      navigate("/login", { replace: true })
    }

    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [navigate])

  return { user, ready }
}

// ==========================================
// Async Data Loading
// ==========================================
//
// Standard { data, loading, error, reload } for any API call, so every page
// handles loading and failure the same way.

export function useAsync<T>(
  loader: () => Promise<T>,
  { enabled = true }: { enabled?: boolean } = {},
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

  useEffect(() => {
    if (!enabled) {
      setLoading(false)
      return
    }
    void run()
  }, [enabled, run])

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
