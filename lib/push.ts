// Firebase Cloud Messaging registration (web).
//
// Gets a device token from FCM and hands it to the backend, which stores it
// and uses it to reach this device when the app is closed. Foreground messages
// are routed into the existing in-app notification store so a push that lands
// while the app is open looks exactly like every other alert.
//
// Everything here is optional and fails soft. Push is an ENHANCEMENT: the
// notification rows are always in MongoDB and always readable in the app, so
// a browser without support, a denied permission or a missing VAPID key costs
// background delivery only — never the alert itself.
//
// Deliberately separate from lib/firebase.ts, which owns phone OTP. They share
// the same Firebase project config but nothing else, and messaging must not be
// pulled into the OTP chunk (or vice versa).

import { getApps, getApp, initializeApp, type FirebaseApp } from "firebase/app"

import { api } from "./api"
import { notify } from "./notifications"

// ==========================================
// Configuration
// ==========================================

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

// The Web Push certificate key pair from
// Firebase Console -> Project settings -> Cloud Messaging -> Web configuration.
// Public by design, like the rest of the VITE_FIREBASE_* values.
const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined

export const isPushSupported = (): boolean =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "Notification" in window &&
  "PushManager" in window

export const isPushConfigured = Boolean(
  config.apiKey && config.projectId && config.appId && VAPID_KEY,
)

// The token currently registered with the backend, so unregister() on logout
// knows what to remove without another round-trip to FCM.
let registeredToken: string | null = null

// ==========================================
// Service worker
// ==========================================
//
// Background delivery needs a worker at the ORIGIN ROOT — the browser will not
// let a worker scoped to a subpath receive pushes for the whole app. It is
// therefore served from public/firebase-messaging-sw.js, and its Firebase
// config is passed as query parameters because a service worker cannot read
// import.meta.env.

async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  try {
    const params = new URLSearchParams({
      apiKey: config.apiKey ?? "",
      authDomain: config.authDomain ?? "",
      projectId: config.projectId ?? "",
      storageBucket: config.storageBucket ?? "",
      messagingSenderId: config.messagingSenderId ?? "",
      appId: config.appId ?? "",
    })

    return await navigator.serviceWorker.register(
      `/firebase-messaging-sw.js?${params.toString()}`,
      { scope: "/" },
    )
  } catch (error) {
    console.warn("Push: service worker registration failed", error)
    return null
  }
}

// ==========================================
// Firebase app
// ==========================================

function getPushApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(config)
}

// ==========================================
// Permission
// ==========================================

export type PermissionState = "granted" | "denied" | "default" | "unsupported"

export function getPermission(): PermissionState {
  if (!isPushSupported()) return "unsupported"
  return Notification.permission as PermissionState
}

/**
 * Asks the browser for notification permission.
 *
 * Call this from a click, never on page load: an unprompted permission dialog
 * is the fastest way to get permanently denied, and a denial cannot be undone
 * from JavaScript.
 */
export async function requestPermission(): Promise<PermissionState> {
  if (!isPushSupported()) return "unsupported"
  if (Notification.permission !== "default") {
    return Notification.permission as PermissionState
  }

  try {
    return (await Notification.requestPermission()) as PermissionState
  } catch {
    return "denied"
  }
}

// ==========================================
// Registration
// ==========================================

export type RegisterResult = {
  ok: boolean
  token: string | null
  // Why it did not register, for the settings screen to show.
  reason: string
}

/**
 * Registers this device for push and stores the token on the backend.
 *
 * `role` decides which session signs the request, and therefore whether the
 * token is filed against the user or the guardian — a shared device can hold
 * both independently.
 *
 * Never throws.
 */
export async function registerForPush(
  role: "user" | "guardian" = "user",
): Promise<RegisterResult> {
  if (!isPushSupported()) {
    return { ok: false, token: null, reason: "This browser doesn't support push notifications." }
  }

  if (!isPushConfigured) {
    return {
      ok: false,
      token: null,
      reason:
        "Push isn't configured. Set VITE_FIREBASE_VAPID_KEY (and the VITE_FIREBASE_* values) in your .env.",
    }
  }

  const permission = await requestPermission()

  if (permission !== "granted") {
    return {
      ok: false,
      token: null,
      reason:
        permission === "denied"
          ? "Notifications are blocked for this site. Enable them in your browser's site settings."
          : "Notification permission wasn't granted.",
    }
  }

  try {
    // Imported dynamically so the messaging SDK is only downloaded once someone
    // actually enables push, rather than on every page load.
    const { getMessaging, getToken, isSupported } = await import("firebase/messaging")

    if (!(await isSupported())) {
      return { ok: false, token: null, reason: "This browser doesn't support Firebase messaging." }
    }

    const serviceWorkerRegistration = await registerServiceWorker()

    if (!serviceWorkerRegistration) {
      return { ok: false, token: null, reason: "Couldn't register the notification service worker." }
    }

    const messaging = getMessaging(getPushApp())

    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration,
    })

    if (!token) {
      return { ok: false, token: null, reason: "FCM didn't return a device token." }
    }

    const { pushConfigured } = await api.registerPushToken({ token, platform: "web" }, role)

    registeredToken = token

    // Start relaying foreground messages now that this device is registered.
    listenForForegroundMessages()

    return {
      ok: true,
      token,
      // The device is registered either way; this distinguishes "we'll reach
      // you" from "we'll reach you once the server has its FCM credentials".
      reason: pushConfigured
        ? ""
        : "Device registered, but the server has no Firebase credentials yet, so pushes won't be delivered.",
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Push registration failed."
    console.warn("Push: registration failed", error)
    return { ok: false, token: null, reason: message }
  }
}

/** Removes this device's token from the backend. Called on sign-out. */
export async function unregisterFromPush(
  role: "user" | "guardian" = "user",
): Promise<void> {
  if (!registeredToken) return

  try {
    await api.unregisterPushToken(registeredToken, role)
  } catch {
    // A token left behind is pruned by the backend the first time FCM reports
    // it as unregistered, so this is not worth surfacing.
  } finally {
    registeredToken = null
  }
}

// ==========================================
// Foreground messages
// ==========================================
//
// The service worker only handles pushes that arrive while the app is closed
// or backgrounded. A push that lands with the tab focused is delivered here
// instead, and is routed into the existing in-app store so it appears as a
// toast and an inbox row like any other alert.

let listening = false

export function listenForForegroundMessages() {
  if (listening || !isPushSupported() || !isPushConfigured) return

  listening = true

  void (async () => {
    try {
      const { getMessaging, onMessage, isSupported } = await import("firebase/messaging")

      if (!(await isSupported())) return

      onMessage(getMessaging(getPushApp()), (payload) => {
        const title = payload.notification?.title || payload.data?.title || "SHEild"
        const body = payload.notification?.body || payload.data?.body || ""
        const severity = payload.data?.severity

        notify(
          severity === "danger" ? "sos-triggered" : "guardian-notified",
          {
            title,
            body,
            tone:
              severity === "danger"
                ? "danger"
                : severity === "warning"
                  ? "warning"
                  : severity === "success"
                    ? "success"
                    : "info",
            category: severity === "danger" ? "emergency" : "guardian",
          },
        )
      })
    } catch (error) {
      console.warn("Push: foreground listener failed", error)
      listening = false
    }
  })()
}
