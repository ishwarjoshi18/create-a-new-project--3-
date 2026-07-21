// Session hardening.
//
// Three gaps this closes, none of which touch the auth flow itself:
//
//   1. A JWT that expires mid-session produced a 401 on the next request, and
//      the user found out by watching a page fail. Expiry is now known up
//      front, so the app can warn before it happens and sign out cleanly when
//      it does.
//   2. "Secure logout" previously meant removing two localStorage keys. It now
//      clears every trace a session leaves behind, in one place that cannot
//      drift from the code that wrote them.
//   3. Nothing recognised the device. A stable local id lets the app tell a
//      returning browser from a new one and show the user their own session
//      list.
//
// All of it is client-side by necessity: the backend issues stateless JWTs
// with no session table and no revocation list, and adding one would change
// the auth flow. That limit is stated in the UI rather than papered over.

import { clearAllSessions, getGuardianToken, getToken } from "./auth"
import { clearNotifications } from "./notifications"

// ==========================================
// Token inspection
// ==========================================

export type TokenClaims = {
  id?: string
  sheildId?: string
  guardianId?: string
  role?: string
  iat?: number
  exp?: number
}

/**
 * Reads a JWT's claims without verifying it.
 *
 * The signature cannot be checked in the browser — the secret is server-side,
 * which is the point. This is used only to know when to stop trusting a token
 * locally; every actual authorisation decision still happens on the server.
 */
export function readClaims(token: string | null): TokenClaims | null {
  if (!token) return null

  const [, payload] = token.split(".")
  if (!payload) return null

  try {
    // base64url -> base64, then decode as UTF-8 so non-ASCII names survive.
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/")
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes)) as TokenClaims
  } catch {
    return null
  }
}

export type SessionState = {
  valid: boolean
  expiresAt: number | null
  msRemaining: number | null
  // True inside the warning window, so the UI can offer a graceful re-sign-in
  // instead of interrupting mid-journey.
  expiringSoon: boolean
}

// Long enough to finish what you are doing and sign in again deliberately.
export const EXPIRY_WARNING_MS = 30 * 60 * 1000

export function inspectSession(role: "user" | "guardian" = "user"): SessionState {
  const token = role === "guardian" ? getGuardianToken() : getToken()
  const claims = readClaims(token)

  if (!token) {
    return { valid: false, expiresAt: null, msRemaining: null, expiringSoon: false }
  }

  // A token with no exp claim cannot be reasoned about locally; treat it as
  // valid and let the server be the authority.
  if (!claims?.exp) {
    return { valid: true, expiresAt: null, msRemaining: null, expiringSoon: false }
  }

  const expiresAt = claims.exp * 1000
  const msRemaining = expiresAt - Date.now()

  return {
    valid: msRemaining > 0,
    expiresAt,
    msRemaining,
    expiringSoon: msRemaining > 0 && msRemaining <= EXPIRY_WARNING_MS,
  }
}

// ==========================================
// Device recognition
// ==========================================
//
// A random id in localStorage, not a fingerprint. Canvas and font
// fingerprinting would identify the device more reliably and would also track
// someone across a signed-out state — that is surveillance, not security, and
// it is not what this is for. A cleared browser looks like a new device, which
// is the correct trade.

const DEVICE_ID_KEY = "sheild.device.id"
const DEVICE_NAME_KEY = "sheild.device.name"
const KNOWN_DEVICES_KEY = "sheild.devices"

export type KnownDevice = {
  id: string
  name: string
  firstSeen: number
  lastSeen: number
  // The account this device was last used with, so the list is meaningful.
  role: "user" | "guardian"
}

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }
  // Older Safari. Not cryptographically meaningful — this id is an identifier,
  // not a secret, and the server never trusts it.
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function getDeviceId(): string {
  if (typeof window === "undefined") return "server"

  let id = localStorage.getItem(DEVICE_ID_KEY)
  if (!id) {
    id = randomId()
    localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

/** A human label for this browser, derived from the UA. Best-effort. */
export function describeDevice(): string {
  if (typeof navigator === "undefined") return "Unknown device"

  const stored = localStorage.getItem(DEVICE_NAME_KEY)
  if (stored) return stored

  const ua = navigator.userAgent

  const browser =
    /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari"
    : "Browser"

  const platform =
    /Android/.test(ua) ? "Android"
    : /iPhone|iPad|iPod/.test(ua) ? "iOS"
    : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "macOS"
    : /Linux/.test(ua) ? "Linux"
    : "Unknown OS"

  const name = `${browser} on ${platform}`
  localStorage.setItem(DEVICE_NAME_KEY, name)
  return name
}

function readDevices(): KnownDevice[] {
  if (typeof window === "undefined") return []
  try {
    const raw = localStorage.getItem(KNOWN_DEVICES_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as KnownDevice[]) : []
  } catch {
    return []
  }
}

function writeDevices(devices: KnownDevice[]) {
  if (typeof window === "undefined") return
  try {
    localStorage.setItem(KNOWN_DEVICES_KEY, JSON.stringify(devices.slice(0, 10)))
  } catch {
    /* quota or private mode; recognition degrades, nothing breaks */
  }
}

export type DeviceRecognition = {
  device: KnownDevice
  // False the first time this browser is used with SHEild.
  recognised: boolean
}

/** Records this sign-in and reports whether the device has been seen before. */
export function recogniseDevice(role: "user" | "guardian" = "user"): DeviceRecognition {
  const id = getDeviceId()
  const now = Date.now()
  const devices = readDevices()

  const existing = devices.find((device) => device.id === id)

  if (existing) {
    existing.lastSeen = now
    existing.role = role
    writeDevices([existing, ...devices.filter((d) => d.id !== id)])
    return { device: existing, recognised: true }
  }

  const device: KnownDevice = {
    id,
    name: describeDevice(),
    firstSeen: now,
    lastSeen: now,
    role,
  }
  writeDevices([device, ...devices])
  return { device, recognised: false }
}

export function listDevices(): KnownDevice[] {
  return readDevices().sort((a, b) => b.lastSeen - a.lastSeen)
}

export function forgetDevice(id: string) {
  writeDevices(readDevices().filter((device) => device.id !== id))
}

// ==========================================
// Secure logout
// ==========================================

// Everything a signed-in session leaves behind, declared in one place so
// logout cannot drift from the code that writes it.
const SESSION_KEYS = [
  "sheild.token",
  "sheild.user",
  "sheild.guardian.token",
  "sheild.guardian",
]

const SESSION_SCOPED_KEYS = ["sheild.assistant.history", "sheild.notifications"]

/**
 * Ends the session and removes every local trace of it.
 *
 * Note the honest limit: the backend issues stateless JWTs with no revocation
 * list, so a token copied off this device before logout stays valid until it
 * expires. Server-side revocation needs a session store, which is a backend
 * change beyond this build.
 */
export function secureLogout() {
  // Sockets authenticate with the stored token and would otherwise reconnect
  // on a session that no longer exists.
  //
  // Imported dynamically on purpose. lib/hooks imports this module, and hooks
  // is imported by every authenticated page — a static import here pulled the
  // whole socket.io client into the shared chunk, so every page paid ~35 kB
  // for a connection most of them never open. Logout is a user gesture with a
  // navigation after it, so the extra tick costs nothing.
  void import("./realtime")
    .then((realtime) => realtime.disconnectRealtime())
    .catch(() => {
      /* never loaded, so there is nothing to disconnect */
    })

  clearNotifications()
  clearAllSessions()

  if (typeof window !== "undefined") {
    for (const key of SESSION_KEYS) localStorage.removeItem(key)
    for (const key of SESSION_SCOPED_KEYS) {
      sessionStorage.removeItem(key)
      localStorage.removeItem(key)
    }

    // Voice guidance preference and the device identity deliberately survive:
    // they are not session data, and re-learning them on every sign-in would
    // make the app worse without making it safer.
  }
}

// ==========================================
// Session recovery
// ==========================================

const RECOVERY_KEY = "sheild.session.recovery"

export type RecoveryPoint = {
  route: string
  journeyId?: string
  at: number
}

// A recovery point older than this is stale — the journey it described has
// almost certainly finished.
const RECOVERY_TTL_MS = 6 * 60 * 60 * 1000

/**
 * Remembers where the user was, so a reload, a crash or a session timeout can
 * return them to it instead of dropping them on the dashboard.
 */
export function saveRecoveryPoint(point: Omit<RecoveryPoint, "at">) {
  if (typeof window === "undefined") return
  try {
    sessionStorage.setItem(
      RECOVERY_KEY,
      JSON.stringify({ ...point, at: Date.now() } satisfies RecoveryPoint),
    )
  } catch {
    /* private mode; recovery is a convenience, not a requirement */
  }
}

export function readRecoveryPoint(): RecoveryPoint | null {
  if (typeof window === "undefined") return null
  try {
    const raw = sessionStorage.getItem(RECOVERY_KEY)
    if (!raw) return null
    const point = JSON.parse(raw) as RecoveryPoint
    if (!point?.route || Date.now() - point.at > RECOVERY_TTL_MS) {
      sessionStorage.removeItem(RECOVERY_KEY)
      return null
    }
    return point
  } catch {
    return null
  }
}

export function clearRecoveryPoint() {
  if (typeof window === "undefined") return
  sessionStorage.removeItem(RECOVERY_KEY)
}
