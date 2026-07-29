// Real-time client.
//
// Socket.IO connection to the SHEild backend, authenticated with the JWT the
// REST client already holds. Nothing here replaces an API call: every screen
// still loads and acts over HTTP. Sockets only remove the wait between an
// event happening and the other side seeing it, and every consumer keeps its
// existing poll as a fallback for when the socket is down.

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react"
import { io, type Socket } from "socket.io-client"

import { getGuardianToken, getToken } from "./auth"

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://localhost:5000"

export type RealtimeRole = "user" | "guardian"

// ==========================================
// Event names
// ==========================================
//
// Must stay in sync with Server/realtime/events.js.

export const RT = {
  JOURNEY_STARTED: "journey:started",
  JOURNEY_ENDED: "journey:ended",
  JOURNEY_STATUS: "journey:status",
  JOURNEY_LOCATION: "journey:location",
  JOURNEY_TELEMETRY: "journey:telemetry",
  JOURNEY_SOS: "journey:sos",
  JOURNEY_SAFE_ARRIVAL: "journey:safe-arrival",
  GUARDIAN_CONNECTED: "guardian:connected",
  GUARDIAN_DISCONNECTED: "guardian:disconnected",
  GUARDIAN_ACKNOWLEDGED: "guardian:acknowledged",
  PRESENCE: "presence",
  ALERT: "alert",
  // A notification row was persisted by the backend. Carries the saved
  // document, so an open inbox updates without waiting for a refetch. The
  // payload names its recipient because the room holds the traveller and every
  // guardian.
  NOTIFICATION: "notification:new",
  // A journey timeline row was appended. Both the traveller and their
  // guardians watch the same timeline, so one event serves both.
  TIMELINE_EVENT: "timeline:event",
  READY: "realtime:ready",
} as const

export const RT_SEND = {
  LOCATION: "journey:location",
  TELEMETRY: "journey:telemetry",
  ALERT: "alert:raise",
  ACKNOWLEDGE: "guardian:acknowledge",
  PRESENCE_SYNC: "presence:sync",
} as const

// ==========================================
// Payload shapes
// ==========================================

export type RealtimeLocation = {
  journeyId?: string
  currentLocation: { latitude: number; longitude: number; address?: string }
  speedKmh?: number | null
  heading?: number | null
  accuracyMeters?: number | null
  persisted?: boolean
  at: number
}

export type RealtimeTelemetry = {
  journeyId?: string
  batteryLevel: number | null
  batteryCharging: boolean
  online: boolean
  effectiveType: string | null
  gpsHealthy: boolean
  speedKmh: number | null
  riskLevel: string | null
  riskScore: number | null
  at: number
}

export type RealtimeAlert = {
  kind: string
  category: "journey" | "guardian" | "ai" | "navigation" | "emergency" | "weather"
  severity: "info" | "success" | "warning" | "danger"
  title: string
  body?: string
  journeyId?: string
  from?: RealtimeRole
  fromName?: string | null
  at: number
}

export type RealtimePresence = {
  sheildId: string
  userOnline: boolean
  guardiansOnline: number
  guardians: {
    guardianId: string
    name: string
    relation: string
    connectedAt: number
  }[]
  at: number
}

export type RealtimeAcknowledgement = {
  guardianId: string
  name: string
  relation: string
  journeyId?: string
  at: number
}

// ==========================================
// Connection singleton (one per role)
// ==========================================
//
// A user and a guardian can be signed in on the same device under separate
// tokens, so each role owns its own socket rather than sharing one.

type Entry = {
  socket: Socket
  refs: number
}

const sockets = new Map<RealtimeRole, Entry>()

// Connection status, exposed through useSyncExternalStore so any component
// can render a live/offline indicator without prop drilling.
const status: Record<RealtimeRole, boolean> = { user: false, guardian: false }
const statusListeners = new Set<() => void>()

// Bumped whenever a socket is created or torn down, so subscribers can attach
// their listeners as soon as one exists.
let revision = 0

function publishStatus(role: RealtimeRole, connected: boolean) {
  if (status[role] === connected) return
  status[role] = connected
  for (const listener of statusListeners) listener()
}

function bumpRevision() {
  revision += 1
  for (const listener of statusListeners) listener()
}

function tokenFor(role: RealtimeRole): string | null {
  return role === "guardian" ? getGuardianToken() : getToken()
}

function acquire(role: RealtimeRole): Socket | null {
  const token = tokenFor(role)
  if (!token) return null

  const existing = sockets.get(role)
  if (existing) {
    existing.refs += 1
    return existing.socket
  }

  const socket = io(API_BASE, {
    auth: { token, role },
    transports: ["websocket", "polling"],
    // A dropped connection on a moving phone is normal, so reconnection is
    // aggressive at first and then backs off.
    reconnection: true,
    reconnectionDelay: 800,
    reconnectionDelayMax: 8000,
    timeout: 12000,
    autoConnect: true,
  })

  socket.on("connect", () => publishStatus(role, true))
  socket.on("disconnect", () => publishStatus(role, false))
  socket.on("connect_error", () => publishStatus(role, false))

  sockets.set(role, { socket, refs: 1 })
  bumpRevision()
  return socket
}

function release(role: RealtimeRole) {
  const entry = sockets.get(role)
  if (!entry) return

  entry.refs -= 1
  if (entry.refs > 0) return

  entry.socket.removeAllListeners()
  entry.socket.disconnect()
  sockets.delete(role)
  publishStatus(role, false)
  bumpRevision()
}

// Called on sign-out so a stale token is never reused by a reconnect.
export function disconnectRealtime(role?: RealtimeRole) {
  for (const [key, entry] of sockets) {
    if (role && key !== role) continue
    entry.socket.removeAllListeners()
    entry.socket.disconnect()
    sockets.delete(key)
    publishStatus(key, false)
  }
  bumpRevision()
}

// ==========================================
// Hooks
// ==========================================

export type RealtimeHandle = {
  connected: boolean
  // Returns false when there is no socket, so callers can fall back to REST.
  emit: (event: string, payload?: unknown) => boolean
}

function subscribeStatus(listener: () => void) {
  statusListeners.add(listener)
  return () => {
    statusListeners.delete(listener)
  }
}

/**
 * Opens (or joins) the connection for a role and keeps it alive for as long as
 * the component is mounted.
 */
export function useRealtime(
  role: RealtimeRole,
  { enabled = true }: { enabled?: boolean } = {},
): RealtimeHandle {
  const socketRef = useRef<Socket | null>(null)

  useEffect(() => {
    if (!enabled) return

    socketRef.current = acquire(role)

    return () => {
      socketRef.current = null
      release(role)
    }
  }, [role, enabled])

  const connected = useSyncExternalStore(
    subscribeStatus,
    () => status[role],
    () => false,
  )

  const emit = useCallback((event: string, payload?: unknown) => {
    const socket = socketRef.current
    if (!socket || !socket.connected) return false
    socket.emit(event, payload)
    return true
  }, [])

  return { connected, emit }
}

// Changes whenever a socket is created, connected, dropped or torn down.
// Subscribing to it is what lets useRealtimeEvent attach its listener to a
// socket that did not exist yet on its first effect pass.
export function useRealtimeRevision(): number {
  return useSyncExternalStore(
    subscribeStatus,
    () => revision,
    () => 0,
  )
}

/**
 * Subscribes to one server event. The handler is kept in a ref, so passing an
 * inline arrow function does not re-subscribe on every render.
 */
export function useRealtimeEvent<T>(
  role: RealtimeRole,
  event: string,
  handler: (payload: T) => void,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  const rev = useRealtimeRevision()

  useEffect(() => {
    if (!enabled) return

    const socket = sockets.get(role)?.socket
    if (!socket) return

    const listener = (payload: T) => handlerRef.current(payload)
    socket.on(event, listener)

    return () => {
      socket.off(event, listener)
    }
  }, [role, event, enabled, rev])
}
