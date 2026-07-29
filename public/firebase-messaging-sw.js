/* eslint-disable no-undef */
//
// Firebase Cloud Messaging service worker.
//
// This is what makes "guardians receive notifications even if the app is
// closed" true. The browser keeps this worker registered after the tab is gone
// and wakes it when a push arrives, so an SOS reaches the device with no SHEild
// tab open anywhere.
//
// Served from /public so it lands at the ORIGIN ROOT. A worker scoped to a
// subpath cannot receive pushes for the whole app.
//
// It is a classic service worker, not a module: it cannot use import.meta.env,
// npm resolution or the app's bundle. Firebase is therefore loaded from the
// compat CDN builds, and the project config arrives as query parameters on the
// registration URL (see registerServiceWorker in lib/push.ts).

importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js")
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js")

// ==========================================
// Config
// ==========================================

const params = new URL(self.location.href).searchParams

const config = {
  apiKey: params.get("apiKey"),
  authDomain: params.get("authDomain"),
  projectId: params.get("projectId"),
  storageBucket: params.get("storageBucket"),
  messagingSenderId: params.get("messagingSenderId"),
  appId: params.get("appId"),
}

// ==========================================
// Background handler
// ==========================================

if (config.apiKey && config.projectId && config.appId) {
  firebase.initializeApp(config)

  const messaging = firebase.messaging()

  messaging.onBackgroundMessage((payload) => {
    const data = payload.data || {}
    const notification = payload.notification || {}

    const title = notification.title || data.title || "SHEild"
    const body = notification.body || data.body || ""

    // An SOS must stay on screen until it is acted on and must vibrate
    // insistently; a routine check-in must not.
    const urgent = data.severity === "danger"

    // Buttons travel as JSON in the data payload so the background
    // notification offers the same choices as the in-app row.
    let actions = []
    try {
      actions = JSON.parse(data.actions || "[]")
        // The Notification API allows at most two actions in practice.
        .slice(0, 2)
        .map((entry) => ({ action: entry.action, title: entry.label }))
    } catch {
      actions = []
    }

    self.registration.showNotification(title, {
      body,
      icon: "/icons/sheild-192.png",
      badge: "/icons/sheild-badge.png",
      // A shared tag means a second SOS replaces the first rather than
      // stacking; `renotify` makes the device alert again anyway.
      tag: urgent ? "sheild-sos" : `sheild-${data.type || "alert"}`,
      renotify: urgent,
      requireInteraction: urgent,
      vibrate: urgent ? [800, 300, 800, 300, 800] : [200],
      silent: false,
      actions,
      data: {
        link: data.link || "/notifications",
        notificationId: data.notificationId || "",
        journeyId: data.journeyId || "",
        type: data.type || "",
      },
    })
  })
}

// ==========================================
// Click handling
// ==========================================
//
// Focus an already-open SHEild tab and navigate it, rather than opening a
// second one. During an emergency the last thing anyone needs is three tabs.

self.addEventListener("notificationclick", (event) => {
  event.notification.close()

  const data = event.notification.data || {}

  // An action button chooses its own destination; the body of the
  // notification falls back to the link the server sent.
  const target =
    event.action === "trigger-sos"
      ? "/sos"
      : event.action === "confirm-safe" || event.action === "confirm-arrival"
        ? "/live-tracking"
        : event.action === "view-location"
          ? data.link || "/guardian/portal"
          : data.link || "/notifications"

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      })

      for (const client of clientList) {
        if ("focus" in client) {
          await client.focus()
          // Told rather than navigated, so the SPA router handles it and the
          // app is not reloaded from scratch mid-emergency.
          client.postMessage({ type: "sheild:notification-click", target, data })
          return
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(target)
      }
    })(),
  )
})

// Take over immediately on update instead of waiting for every tab to close,
// so a fix to this file is live on the next page load.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
