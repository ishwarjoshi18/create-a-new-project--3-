// In-app notification centre.
//
// A module-level store rather than a context, so nothing needs to be added to
// the provider tree in main.tsx and the existing toast system is untouched.
// Toasts remain for direct feedback on a user action ("Profile updated");
// these are journey events that arrive on their own.
//
// Two views over the same events:
//
//   feed   — the persistent inbox. Survives a reload, carries a read flag and
//            a category, and is what the bell renders.
//   toasts — the transient stack that appears over the map. Only events raised
//            during this session ever enter it, so reopening the app does not
//            replay yesterday's alerts at you.

import { useSyncExternalStore } from "react"

export type NotificationTone = "info" | "success" | "warning" | "danger"

// Notification Center categories. Mirrors ALERT_CATEGORIES in
// Server/realtime/events.js.
export type NotificationCategory =
  | "journey"
  | "guardian"
  | "ai"
  | "navigation"
  | "emergency"
  | "weather"

export const CATEGORIES: { value: NotificationCategory; label: string }[] = [
  { value: "journey", label: "Journey" },
  { value: "guardian", label: "Guardian" },
  { value: "ai", label: "AI" },
  { value: "navigation", label: "Navigation" },
  { value: "emergency", label: "Emergency" },
  { value: "weather", label: "Weather" },
]

export type NotificationKind =
  | "journey-started"
  | "journey-paused"
  | "journey-resumed"
  | "journey-ended"
  | "route-changed"
  | "destination-near"
  | "low-battery"
  | "no-internet"
  | "back-online"
  | "gps-lost"
  | "gps-restored"
  | "unsafe-area"
  | "heavy-rain"
  | "sos-triggered"
  | "safe-arrival"
  | "guardian-notified"
  | "guardian-connected"
  | "guardian-disconnected"
  | "guardian-acknowledged"
  | "off-route"
  | "long-stop"
  | "night-travel"
  | "risk-escalated"
  | "ai-recommendation"

type Preset = {
  title: string
  tone: NotificationTone
  category: NotificationCategory
  sticky?: boolean
}

const DEFAULTS: Record<NotificationKind, Preset> = {
  "journey-started": { title: "Journey started", tone: "success", category: "journey" },
  "journey-paused": { title: "Journey paused", tone: "info", category: "journey" },
  "journey-resumed": { title: "Journey resumed", tone: "success", category: "journey" },
  "journey-ended": { title: "Journey ended", tone: "info", category: "journey" },
  "route-changed": { title: "Route changed", tone: "info", category: "navigation" },
  "destination-near": { title: "Destination is near", tone: "success", category: "navigation" },
  "low-battery": { title: "Battery is low", tone: "warning", category: "journey", sticky: true },
  "no-internet": { title: "No internet connection", tone: "danger", category: "journey", sticky: true },
  "back-online": { title: "Back online", tone: "success", category: "journey" },
  "gps-lost": { title: "GPS signal lost", tone: "warning", category: "navigation", sticky: true },
  "gps-restored": { title: "GPS signal restored", tone: "success", category: "navigation" },
  "unsafe-area": { title: "Entering a higher-risk area", tone: "warning", category: "ai", sticky: true },
  "heavy-rain": { title: "Severe weather on your route", tone: "warning", category: "weather" },
  "sos-triggered": { title: "Emergency SOS sent", tone: "danger", category: "emergency", sticky: true },
  "safe-arrival": { title: "Arrived safely", tone: "success", category: "journey" },
  "guardian-notified": { title: "Guardians notified", tone: "info", category: "guardian" },
  "guardian-connected": { title: "Guardian is watching", tone: "success", category: "guardian" },
  "guardian-disconnected": { title: "Guardian went offline", tone: "warning", category: "guardian" },
  "guardian-acknowledged": { title: "Guardian acknowledged your journey", tone: "success", category: "guardian" },
  "off-route": { title: "You have left the planned route", tone: "warning", category: "navigation", sticky: true },
  "long-stop": { title: "Stopped for a while", tone: "warning", category: "ai", sticky: true },
  "night-travel": { title: "Travelling at night", tone: "info", category: "ai" },
  "risk-escalated": { title: "Risk level increased", tone: "warning", category: "ai", sticky: true },
  "ai-recommendation": { title: "Safety recommendation", tone: "info", category: "ai" },
}

export type AppNotification = {
  id: string
  kind: NotificationKind
  category: NotificationCategory
  title: string
  body?: string
  tone: NotificationTone
  at: number
  read: boolean
  // Transient notifications disappear on their own; the rest stay in the toast
  // stack until dismissed.
  sticky?: boolean
}

// The inbox holds more than the toast stack ever showed, because it is now
// scrollable history rather than an overlay.
const MAX_FEED = 100
const STORAGE_KEY = "sheild.notifications"

let feed: AppNotification[] = []
let toasts: AppNotification[] = []
const listeners = new Set<() => void>()

// Kinds that should not re-fire while the same condition persists.
const activeOnce = new Set<NotificationKind>()

let seq = 0

// ==========================================
// Persistence
// ==========================================
//
// sessionStorage, not localStorage: alerts are journey-scoped and a shared
// device must not surface the previous person's journey history.

function load() {
  if (typeof window === "undefined") return
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      feed = parsed
        .filter(
          (n): n is AppNotification =>
            !!n && typeof n.id === "string" && typeof n.title === "string",
        )
        .slice(0, MAX_FEED)
    }
  } catch {
    // Corrupt storage must never take the app down; start from empty.
    feed = []
  }
}

function persist() {
  if (typeof window === "undefined") return
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(feed))
  } catch {
    // Quota or private mode; the in-memory feed still works.
  }
}

load()

function emit() {
  persist()
  for (const listener of listeners) listener()
}

// ==========================================
// Writing
// ==========================================

export function notify(
  kind: NotificationKind,
  options: {
    body?: string
    title?: string
    tone?: NotificationTone
    category?: NotificationCategory
    once?: boolean
    // Record it in the inbox without showing a toast — used for the steady
    // trickle of guardian telemetry that should not interrupt the map.
    silent?: boolean
    at?: number
  } = {},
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
    category: options.category ?? preset.category,
    title: options.title ?? preset.title,
    body: options.body,
    tone: options.tone ?? preset.tone,
    sticky: preset.sticky,
    at: options.at ?? Date.now(),
    read: false,
  }

  feed = [notification, ...feed].slice(0, MAX_FEED)
  if (!options.silent) toasts = [notification, ...toasts].slice(0, 10)

  emit()
  return notification
}

// Lets a "once" condition fire again after it has cleared.
export function resetOnce(kind: NotificationKind) {
  activeOnce.delete(kind)
}

// Removes a notification from the toast stack. It stays in the inbox, marked
// read — dismissing an alert you have seen should not erase the record of it.
export function dismiss(id: string) {
  toasts = toasts.filter((n) => n.id !== id)
  feed = feed.map((n) => (n.id === id ? { ...n, read: true } : n))
  emit()
}

export function markRead(id: string) {
  feed = feed.map((n) => (n.id === id ? { ...n, read: true } : n))
  emit()
}

export function markAllRead() {
  feed = feed.map((n) => (n.read ? n : { ...n, read: true }))
  emit()
}

export function clearNotifications() {
  feed = []
  toasts = []
  activeOnce.clear()
  emit()
}

// ==========================================
// Reading
// ==========================================

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getFeed = () => feed
const getToasts = () => toasts

/** The persistent inbox, newest first. */
export function useNotifications(): AppNotification[] {
  return useSyncExternalStore(subscribe, getFeed, getFeed)
}

/** The transient stack rendered over the map. */
export function useToasts(): AppNotification[] {
  return useSyncExternalStore(subscribe, getToasts, getToasts)
}

export function useUnreadCount(): number {
  const all = useNotifications()
  return all.reduce((count, n) => count + (n.read ? 0 : 1), 0)
}
