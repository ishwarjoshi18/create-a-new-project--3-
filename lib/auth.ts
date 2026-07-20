// Authentication session for the SHEild app.
//
// Holds the JWT issued by the backend plus the user record returned alongside
// it. Stored in localStorage so a page refresh keeps the user signed in.

import type { GuardianAccount, User } from "./types"

const TOKEN_KEY = "sheild.token"
const USER_KEY = "sheild.user"

// Session-scoped keys written elsewhere in the app. Declared here so logout
// has a single place that knows everything a signed-in session leaves behind.
const OTP_KEY = "sheild.otp"
const OTP_PENDING_KEY = "sheild.pending"
const ASSISTANT_HISTORY_KEY = "sheild.assistant.history"

export function saveSession(token: string, user: User) {
  if (typeof window === "undefined") return
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(TOKEN_KEY)
}

export function getUser(): User | null {
  if (typeof window === "undefined") return null
  const raw = localStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

// Refreshes the cached user without touching the token, e.g. after fetching
// an updated profile.
export function saveUser(user: User) {
  if (typeof window === "undefined") return
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

export function isAuthenticated(): boolean {
  return !!getToken()
}

export function clearAuth() {
  if (typeof window === "undefined") return
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)

  // Everything else this session wrote. Previously only a "sheild.journey"
  // key was removed, which nothing ever writes, while the pending OTP payload
  // (code + contact details) and the assistant transcript both survived logout
  // and were restored for the next person on a shared device.
  sessionStorage.removeItem(OTP_KEY)
  sessionStorage.removeItem(OTP_PENDING_KEY)
  sessionStorage.removeItem(ASSISTANT_HISTORY_KEY)
}

// ==========================================
// Guardian Session
// ==========================================
//
// Kept under separate keys from the user session so a guardian signing in on
// a shared device never overwrites (or inherits) the protected user's token.

const GUARDIAN_TOKEN_KEY = "sheild.guardian.token"
const GUARDIAN_KEY = "sheild.guardian"

export function saveGuardianSession(token: string, guardian: GuardianAccount) {
  if (typeof window === "undefined") return
  localStorage.setItem(GUARDIAN_TOKEN_KEY, token)
  localStorage.setItem(GUARDIAN_KEY, JSON.stringify(guardian))
}

export function getGuardianToken(): string | null {
  if (typeof window === "undefined") return null
  return localStorage.getItem(GUARDIAN_TOKEN_KEY)
}

export function getGuardian(): GuardianAccount | null {
  if (typeof window === "undefined") return null
  const raw = localStorage.getItem(GUARDIAN_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as GuardianAccount
  } catch {
    return null
  }
}

export function isGuardianAuthenticated(): boolean {
  return !!getGuardianToken()
}

export function clearGuardianAuth() {
  if (typeof window === "undefined") return
  localStorage.removeItem(GUARDIAN_TOKEN_KEY)
  localStorage.removeItem(GUARDIAN_KEY)
}

// Ends BOTH sessions. Use where a device may be shared — signing out as a user
// should not leave a guardian signed in, or vice versa.
export function clearAllSessions() {
  clearAuth()
  clearGuardianAuth()
}
