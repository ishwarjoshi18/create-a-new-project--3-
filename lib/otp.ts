// One-time passcode step for the SHEild verification screen.
//
// The backend has no OTP endpoint, so this code is generated and checked
// client-side. It is a confirmation step in the sign-in flow, NOT a security
// boundary — the real authentication is the email/password exchange in
// lib/api.ts, and the resulting JWT is managed by lib/auth.ts.

const OTP_KEY = "sheild.otp"
const PENDING_KEY = "sheild.pending"

export type AuthMethod = "phone" | "email"

export type PendingAuth = {
  mode: "login" | "signup"
  method: AuthMethod
  contact: string
  name?: string
}

function generateCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}

// Generates a code and stashes it for the verify screen.
// Returns it so the UI can surface it (there is no SMS gateway).
export function sendOtp(pending: PendingAuth): string {
  if (typeof window === "undefined") return ""
  const code = generateCode()
  sessionStorage.setItem(OTP_KEY, code)
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  return code
}

export function getPending(): PendingAuth | null {
  if (typeof window === "undefined") return null
  const raw = sessionStorage.getItem(PENDING_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingAuth
  } catch {
    return null
  }
}

export function getActiveCode(): string | null {
  if (typeof window === "undefined") return null
  return sessionStorage.getItem(OTP_KEY)
}

export function verifyOtp(input: string): boolean {
  if (typeof window === "undefined") return false
  const code = sessionStorage.getItem(OTP_KEY)
  const ok = !!code && input === code
  if (ok) {
    sessionStorage.removeItem(OTP_KEY)
    sessionStorage.removeItem(PENDING_KEY)
  }
  return ok
}

export function clearPending() {
  if (typeof window === "undefined") return
  sessionStorage.removeItem(OTP_KEY)
  sessionStorage.removeItem(PENDING_KEY)
}
