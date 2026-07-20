// Authentication session for the SHEild app.
//
// Holds the JWT issued by the backend plus the user record returned alongside
// it. Stored in localStorage so a page refresh keeps the user signed in.

import type { GuardianAccount, User } from "./types"

const TOKEN_KEY = "sheild.token"
const USER_KEY = "sheild.user"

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
  // Clear any journey draft left over from a previous session.
  sessionStorage.removeItem("sheild.journey")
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
