// OTP provider switch.
//
// The phone step talks to this module instead of to Firebase directly, so the
// provider can be swapped by configuration alone.
//
//   VITE_DEMO_OTP=true   -> demo mode: no Firebase, no SMS, no quota. A fixed
//                           code is accepted and every timing rule the UI shows
//                           (five-minute expiry, one-minute resend cooldown) is
//                           enforced here exactly as Firebase enforces it.
//   anything else        -> the existing Firebase implementation, unchanged.
//
// lib/firebase.ts is the real implementation and is not modified. In demo mode
// none of its functions are called, so initializeApp/reCAPTCHA never run and no
// VITE_FIREBASE_* value is required.
//
// What happens *after* verification is identical in both modes: the caller's
// onVerified runs the existing backend auth call, and the SHEild backend stays
// the only source of JWTs, roles and sessions.

import {
  OTP_EXPIRY_MS,
  RESEND_COOLDOWN_MS,
  OtpError,
  firebaseErrorMessage,
  isFirebaseConfigured,
  maskPhone,
  toE164,
  sendPhoneOtp,
  verifyPhoneOtp,
  type OtpSession as FirebaseOtpSession,
} from "@/lib/firebase"

// Re-exported so the phone step has a single import source.
export { OTP_EXPIRY_MS, RESEND_COOLDOWN_MS, OtpError, maskPhone, toE164 }

// ==========================================
// Flag
// ==========================================

// Read once at module load. Vite inlines import.meta.env at build time, so this
// is a constant and the demo branches disappear from a production build made
// with the flag off.
export const DEMO_OTP = import.meta.env.VITE_DEMO_OTP === "true"

// The only code demo mode accepts.
export const DEMO_OTP_CODE = "123456"

// Demo mode needs no configuration; Firebase mode needs its keys.
export const isOtpConfigured = DEMO_OTP || isFirebaseConfigured

// OtpError is already handled first by firebaseErrorMessage, so demo errors
// surface their own message and Firebase errors keep their existing mapping.
export const otpErrorMessage = firebaseErrorMessage

// ==========================================
// Session
// ==========================================

// sentAt is lifted to the top of the union because the countdown and the resend
// cooldown read it directly, and they must not care which provider is active.
export type OtpSession =
  | { mode: "demo"; phone: string; sentAt: number }
  | { mode: "firebase"; sentAt: number; inner: FirebaseOtpSession }

export function isOtpExpired(session: OtpSession): boolean {
  return Date.now() - session.sentAt > OTP_EXPIRY_MS
}

// Demo mode resolves instantly, which reads as a broken button rather than a
// send. These delays keep the "Sending your code…" and "Verifying" states
// visible for about as long as the real thing takes.
const DEMO_SEND_MS = 700
const DEMO_VERIFY_MS = 500

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

// ==========================================
// Send / verify
// ==========================================

export async function sendOtp(phone: string): Promise<OtpSession> {
  if (!DEMO_OTP) {
    const inner = await sendPhoneOtp(phone)
    return { mode: "firebase", sentAt: inner.sentAt, inner }
  }

  const e164 = toE164(phone)

  // The same shape check sendPhoneOtp applies, so a bad number fails in demo
  // mode too instead of silently "sending".
  if (!/^\+\d{11,15}$/.test(e164)) {
    throw new OtpError(
      "auth/invalid-phone-number",
      "That phone number isn't valid. Enter a 10-digit mobile number.",
    )
  }

  await delay(DEMO_SEND_MS)
  return { mode: "demo", phone: e164, sentAt: Date.now() }
}

export async function verifyOtp(
  session: OtpSession,
  code: string,
): Promise<void> {
  if (session.mode === "firebase") {
    await verifyPhoneOtp(session.inner, code)
    return
  }

  const cleaned = code.replace(/\D/g, "")

  if (cleaned.length !== 6) {
    throw new OtpError(
      "auth/missing-verification-code",
      "Enter the 6-digit demo code.",
    )
  }

  if (isOtpExpired(session)) {
    throw new OtpError(
      "auth/code-expired",
      "This code has expired. Request a new one.",
    )
  }

  await delay(DEMO_VERIFY_MS)

  if (cleaned !== DEMO_OTP_CODE) {
    throw new OtpError(
      "auth/invalid-verification-code",
      `That code isn't correct. Demo mode expects ${DEMO_OTP_CODE}.`,
    )
  }

  // Verified. There is no Firebase credential to sign out of, so the caller
  // continues straight into the existing backend flow.
}
