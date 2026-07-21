// In-app notification feed.
//
// A module-level store rather than a context, so nothing needs to be added to
// the provider tree in main.tsx and the existing toast system is untouched.
// Toasts remain for direct feedback on a user action ("Profile updated");
// these are journey events that arrive on their own.

import { useSyncExternalStore } from "react"

export type NotificationTone = "info" | "success" | "warning" | "danger"

export type NotificationKind =
  | "journey-started"
  | "journey-paused"
  | "journey-resumed"
  | "route-changed"
  | "destination-near"
  | "low-battery"
  | "no-internet"
  | "back-online"
  | "unsafe-area"
  | "heavy-rain"
  | "sos-triggered"
  | "safe-arrival"
  | "guardian-notified"
  | "off-route"

export type AppNotification = {
  id: string
  kind: NotificationKind
  title: string
  body?: string
  tone: NotificationTone
  at: number
  // Transient notifications disappear on their own; the rest stay in the feed
  // until dismissed.
  sticky?: boolean
}

const DEFAULTS: Record<NotificationKind, { title: string; tone: NotificationTone; sticky?: boolean }> = {
  "journey-started": { title: "Journey started", tone: "success" },
  "journey-paused": { title: "Journey paused", tone: "info" },
  "journey-resumed": { title: "Journey resumed", tone: "success" },
  "route-changed": { title: "Route changed", tone: "info" },
  "destination-near": { title: "Destination is near", tone: "success" },
  "low-battery": { title: "Battery is low", tone: "warning", sticky: true },
  "no-internet": { title: "No internet connection", tone: "danger", sticky: true },
  "back-online": { title: "Back online", tone: "success" },
  "unsafe-area": { title: "Entering a higher-risk area", tone: "warning", sticky: true },
  "heavy-rain": { title: "Severe weather on your route", tone: "warning" },
  "sos-triggered": { title: "Emergency SOS sent", tone: "danger", sticky: true },
  "safe-arrival": { title: "Arrived safely", tone: "success" },
  "guardian-notified": { title: "Guardians notified", tone: "info" },
  "off-route": { title: "You have left the planned route", tone: "warning", sticky: true },
}

const MAX_FEED = 30

let feed: AppNotification[] = []
const listeners = new Set<() => void>()

// Kinds that should not re-fire while the same condition persists.
const activeOnce = new Set<NotificationKind>()

let seq = 0

function emit() {
  for (const listener of listeners) listener()
}

export function notify(
  kind: NotificationKind,
  options: { body?: string; title?: string; tone?: NotificationTone; once?: boolean } = {},
): AppNotification | null {
  // "once" guards conditions that stay true for a while — low battery would
  // otherwise fire on every telemetry tick.
  if (options.once) {
    if (activeOnce.has(kind)) return null
    activeOnce.add(kind)
  }

  const preset = DEFAULTS[kind]
  seq += 1

  const notification: AppNotification = {
    id: `${Date.now()}-${seq}`,
    kind,
    title: options.title ?? preset.title,
    body: options.body,
    tone: options.tone ?? preset.tone,
    sticky: preset.sticky,
    at: Date.now(),
  }

  feed = [notification, ...feed].slice(0, MAX_FEED)
  emit()
  return notification
}

// Lets a "once" condition fire again after it has cleared.
export function resetOnce(kind: NotificationKind) {
  activeOnce.delete(kind)
}

export function dismiss(id: string) {
  feed = feed.filter((n) => n.id !== id)
  emit()
}

export function clearNotifications() {
  feed = []
  activeOnce.clear()
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => feed
const getServerSnapshot = () => feed

export function useNotifications(): AppNotification[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
