// Firebase phone verification.
//
// Firebase is used for ONE thing: proving the person holds the phone number
// they claim, via real SMS. It is never an application session.
//
// The SHEild backend remains the only source of JWTs, roles, sessions,
// authorization and SHEild IDs. After a code is confirmed we immediately sign
// out of Firebase so no Firebase credential lingers in the browser, and the
// caller then proceeds with the existing backend auth calls unchanged.

import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app"
import {
  getAuth,
  signOut,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  type Auth,
  type ConfirmationResult,
} from "firebase/auth"

// Codes are accepted for five minutes, then a resend is required.
export const OTP_EXPIRY_MS = 5 * 60 * 1000
// A resend cannot be requested for the first minute.
export const RESEND_COOLDOWN_MS = 60 * 1000

// The backend stores bare 10-digit numbers and validates exactly that, so the
// country code lives here rather than in the stored value.
const COUNTRY_CODE = "+91"

const RECAPTCHA_CONTAINER_ID = "sheild-recaptcha"

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as
    | string
    | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
}

export const isFirebaseConfigured = Boolean(
  config.apiKey && config.authDomain && config.projectId && config.appId,
)

// ==========================================
// Errors
// ==========================================

export class OtpError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "OtpError"
    this.code = code
  }
}

// Firebase error codes are not presentable, so each one the phone flow can
// realistically produce gets a message that says what to do next.
export function firebaseErrorMessage(error: unknown): string {
  if (error instanceof OtpError) return error.message

  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : ""

  switch (code) {
    case "auth/invalid-phone-number":
      return "That phone number isn't valid. Enter a 10-digit mobile number."
    case "auth/invalid-verification-code":
      return "That code isn't correct. Check the SMS and try again."
    case "auth/code-expired":
      return "This code has expired. Request a new one."
    case "auth/missing-verification-code":
      return "Enter the 6-digit code from the SMS."
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes before trying again."
    case "auth/quota-exceeded":
      return "SMS limit reached for now. Please try again later."
    case "auth/captcha-check-failed":
      return "Verification check failed. Reload the page and try again."
    case "auth/network-request-failed":
      return "Network problem. Check your connection and try again."
    case "auth/operation-not-allowed":
      return "Phone sign-in isn't enabled for this project."
    default:
      break
  }

  if (error instanceof Error && error.message) return error.message
  return "Couldn't verify your phone number. Please try again."
}

// ==========================================
// Initialisation
// ==========================================

let app: FirebaseApp | null = null
let authInstance: Auth | null = null

function getFirebaseAuth(): Auth {
  if (!isFirebaseConfigured) {
    throw new OtpError(
      "not-configured",
      "Phone verification isn't configured. Set the VITE_FIREBASE_* variables.",
    )
  }

  if (!app) app = getApps().length ? getApp() : initializeApp(config)
  if (!authInstance) {
    authInstance = getAuth(app)
    // Send the SMS in the visitor's own language where Firebase supports it.
    authInstance.useDeviceLanguage()
  }
  return authInstance
}

// ==========================================
// reCAPTCHA
// ==========================================
//
// Kept as a module-level singleton. React StrictMode double-invokes effects in
// development, and rendering a second verifier into the same element throws
// "reCAPTCHA has already been rendered", so it is created once and only torn
// down when a send actually fails.

let verifier: RecaptchaVerifier | null = null

function ensureRecaptcha(auth: Auth): RecaptchaVerifier {
  if (verifier) return verifier

  let container = document.getElementById(RECAPTCHA_CONTAINER_ID)
  if (!container) {
    container = document.createElement("div")
    container.id = RECAPTCHA_CONTAINER_ID
    container.style.display = "none"
    document.body.appendChild(container)
  }

  verifier = new RecaptchaVerifier(auth, container, { size: "invisible" })
  return verifier
}

// A failed send leaves the widget in a state that will reject the next attempt,
// so it is discarded and rebuilt on retry.
function resetRecaptcha() {
  try {
    verifier?.clear()
  } catch {
    /* already torn down */
  }
  verifier = null
  document.getElementById(RECAPTCHA_CONTAINER_ID)?.remove()
}

// ==========================================
// Phone numbers
// ==========================================

// 10 stored digits -> E.164, which is what Firebase requires.
export function toE164(phone: string): string {
  const digits = phone.replace(/\D/g, "")
  if (phone.trim().startsWith("+")) return `+${digits}`
  if (digits.length === 10) return `${COUNTRY_CODE}${digits}`
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`
  return `${COUNTRY_CODE}${digits.slice(-10)}`
}

// Shows enough of the number to recognise it without printing it in full.
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-10)
  if (digits.length < 10) return phone
  return `${COUNTRY_CODE} ${digits.slice(0, 2)}••• ••${digits.slice(-3)}`
}

// ==========================================
// Send / verify
// ==========================================

export type OtpSession = {
  confirmation: ConfirmationResult
  phone: string
  sentAt: number
}

export async function sendPhoneOtp(phone: string): Promise<OtpSession> {
  const auth = getFirebaseAuth()
  const e164 = toE164(phone)

  if (!/^\+\d{11,15}$/.test(e164)) {
    throw new OtpError(
      "auth/invalid-phone-number",
      "That phone number isn't valid. Enter a 10-digit mobile number.",
    )
  }

  try {
    const confirmation = await signInWithPhoneNumber(
      auth,
      e164,
      ensureRecaptcha(auth),
    )
    return { confirmation, phone: e164, sentAt: Date.now() }
  } catch (error) {
    // The widget is single-use once it has failed.
    resetRecaptcha()
    throw error
  }
}

export function isOtpExpired(session: OtpSession): boolean {
  return Date.now() - session.sentAt > OTP_EXPIRY_MS
}

export async function verifyPhoneOtp(
  session: OtpSession,
  code: string,
): Promise<void> {
  const cleaned = code.replace(/\D/g, "")

  if (cleaned.length !== 6) {
    throw new OtpError(
      "auth/missing-verification-code",
      "Enter the 6-digit code from the SMS.",
    )
  }

  // Enforced here as well as by Firebase, so the five-minute window the UI
  // counts down is the window actually applied.
  if (isOtpExpired(session)) {
    throw new OtpError(
      "auth/code-expired",
      "This code has expired. Request a new one.",
    )
  }

  await session.confirmation.confirm(cleaned)

  // Confirming signs in to Firebase. That credential is not the app session —
  // the backend JWT is — so it is discarded immediately.
  try {
    await signOut(getFirebaseAuth())
  } catch {
    /* the verification already succeeded; a failed sign-out is not fatal */
  }
}
