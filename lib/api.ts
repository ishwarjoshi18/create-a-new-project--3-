// SHEild backend client.
//
// One place that knows how to talk to the API: base URL, auth header,
// response unwrapping and error normalisation. Pages never call fetch()
// directly, so loading and error handling stay consistent everywhere.

import { clearAuth, clearGuardianAuth, getGuardianToken, getToken } from "./auth"
import type {
  AiInsight,
  AiStatus,
  AiJourneySummary,
  AiMeta,
  AssistantReply,
  CurrentWeather,
  Guardian,
  GuardianAccount,
  GuardianDashboard,
  ClientTimelineEventType,
  Incident,
  IncidentCategory,
  IncidentCategoryMeta,
  IncidentMapResult,
  AdminAnalytics,
  Journey,
  JourneyRiskAnalysis,
  JourneySummary,
  LocationPoint,
  MediaConfig,
  ModerationAction,
  ModerationLogEntry,
  ModerationQueue,
  ModerationStatus,
  MonthlyAnalytics,
  NotificationAction,
  SafetyAnalytics,
  TimelineEvent,
  UploadedMedia,
  VerificationScore,
  NotificationFeed,
  PushStatus,
  RouteOption,
  SafetySummary,
  ServerNotification,
  ServerNotificationType,
  TravelMode,
  User,
  WeeklyAnalytics,
} from "./types"

// Fired when the server rejects a stored token. Auth guards subscribe to it.
export const UNAUTHORIZED_EVENT = "sheild:unauthorized"

export type GuardianInput = {
  guardianName: string
  phone: string
  relation: string
  email?: string
}

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://localhost:5000"

// Every failure the UI can encounter, in one shape.
export class ApiError extends Error {
  status: number
  errors?: string[]

  constructor(message: string, status: number, errors?: string[]) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.errors = errors
  }

  // True when the server could not be reached at all.
  get isNetworkError() {
    return this.status === 0
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE"
  body?: unknown
  auth?: boolean
  // Which session signs the request. Guardians hold a separate token issued by
  // /api/guardian/login, so guardian-only endpoints must not send the user's.
  role?: "user" | "guardian"
}

async function request<T>(
  path: string,
  { method = "GET", body, auth = false, role = "user" }: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {}

  if (body !== undefined) headers["Content-Type"] = "application/json"

  if (auth) {
    const token = role === "guardian" ? getGuardianToken() : getToken()
    if (token) headers.Authorization = `Bearer ${token}`
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(
      "Can't reach the SHEild server. Check your connection and try again.",
      0,
    )
  }

  const payload = await response.json().catch(() => null)

  if (!response.ok || payload?.success === false) {
    // An expired or invalid token means the stored session is useless.
    if (response.status === 401 && auth) {
      if (role === "guardian") clearGuardianAuth()
      else clearAuth()

      // Clearing storage alone left the user sitting on a fully rendered
      // protected page with stale data, while polling loops kept firing and
      // kept 401-ing. Guards listen for this and send them to sign in.
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { role } }))
      }
    }

    throw new ApiError(
      payload?.message || "Something went wrong. Please try again.",
      response.status,
      payload?.errors,
    )
  }

  return payload as T
}

// ==========================================
// Auth
// ==========================================

export const api = {
  signup: (input: {
    fullName: string
    email: string
    phone: string
    password: string
  }) =>
    request<{ user: User }>("/api/auth/signup", {
      method: "POST",
      body: input,
    }),

  login: (input: { email: string; password: string }) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: input,
    }),

  // "Try Demo": creates and signs in to a real, fictional account server-side,
  // skipping the registration/login/OTP forms. Everything the returned token
  // touches afterwards is the real backend — nothing here is fictional.
  demoLogin: () =>
    request<{ token: string; user: User }>("/api/auth/demo", {
      method: "POST",
    }),

  // ==========================================
  // User
  // ==========================================

  getProfile: () => request<{ user: User }>("/api/user/profile", { auth: true }),

  updateProfile: (input: {
    fullName?: string
    email?: string
    phone?: string
  }) =>
    request<{ user: User }>("/api/user/profile", {
      method: "PUT",
      body: input,
      auth: true,
    }),

  // ==========================================
  // Guardian Management
  // ==========================================

  getGuardians: () =>
    request<{ total: number; maxGuardians: number; guardians: Guardian[] }>(
      "/api/user/guardians",
      { auth: true },
    ),

  addGuardian: (input: GuardianInput) =>
    request<{ guardian: Guardian }>("/api/guardian/add", {
      method: "POST",
      body: input,
      auth: true,
    }),

  updateGuardian: (id: string, input: Partial<GuardianInput>) =>
    request<{ guardian: Guardian }>(`/api/guardian/${id}`, {
      method: "PUT",
      body: input,
      auth: true,
    }),

  deleteGuardian: (id: string) =>
    request<{ guardianId: string }>(`/api/guardian/${id}`, {
      method: "DELETE",
      auth: true,
    }),

  getWeeklyAnalytics: (days?: number) =>
    request<{ analytics: WeeklyAnalytics }>(
      `/api/user/analytics${days ? `?days=${days}` : ""}`,
      { auth: true },
    ),

  getMonthlyAnalytics: (days?: number) =>
    request<{ analytics: MonthlyAnalytics }>(
      `/api/user/analytics/monthly${days ? `?days=${days}` : ""}`,
      { auth: true },
    ),

  // ==========================================
  // Journey
  // ==========================================

  startJourney: (input: {
    sheildId: string
    startLocation: LocationPoint
    destination: LocationPoint
    travelMode?: TravelMode
  }) =>
    request<{ journey: Journey }>("/api/journey/start", {
      method: "POST",
      body: input,
      auth: true,
    }),

  getCurrentJourney: (sheildId: string) =>
    request<{ journey: Journey }>(`/api/journey/current/${sheildId}`, {
      auth: true,
    }),

  // speedKmh is optional and additive: when the device reports it, the backend
  // stores it on the journey's track and the summary uses it for maximum and
  // average speed instead of differencing two fixes. Existing callers that
  // omit it are unaffected.
  updateLocation: (input: {
    journeyId: string
    currentLocation: LocationPoint
    speedKmh?: number
  }) =>
    request<{ currentLocation: LocationPoint; updatedAt: string }>(
      "/api/journey/update-location",
      { method: "PUT", body: input, auth: true },
    ),

  triggerSos: (journeyId: string) =>
    request<{ emergency: { journeyId: string; status: string } }>(
      "/api/journey/sos",
      { method: "PUT", body: { journeyId }, auth: true },
    ),

  confirmSafeArrival: (journeyId: string) =>
    request<{ journey: Journey; safety: SafetySummary | null }>(
      "/api/journey/safe-arrival",
      { method: "PUT", body: { journeyId }, auth: true },
    ),

  // Answers a scheduled "Are you safe?" reminder. The journey stays ACTIVE —
  // this only records that the traveller responded, which resets the
  // missed-check-in escalation clock on the server.
  confirmSafetyCheck: (journeyId: string) =>
    request<{
      journeyId: string
      lastSafeConfirmationAt: string
      status: Journey["status"]
    }>("/api/journey/safety-check", {
      method: "PUT",
      body: { journeyId },
      auth: true,
    }),

  endJourney: (journeyId: string) =>
    request<{ journey: Journey }>("/api/journey/end", {
      method: "PUT",
      body: { journeyId },
      auth: true,
    }),

  getJourneyHistory: (sheildId: string) =>
    request<{ totalJourneys: number; journeys: Journey[] }>(
      `/api/journey/history/${sheildId}`,
      { auth: true },
    ),

  // ==========================================
  // Guardian
  // ==========================================

  // ==========================================
  // Maps (proxied — the API key stays on the server)
  // ==========================================

  geocode: (address: string) =>
    request<{ location: LocationPoint }>(
      `/api/maps/geocode?address=${encodeURIComponent(address)}`,
      { auth: true },
    ),

  reverseGeocode: (latitude: number, longitude: number) =>
    request<{ location: LocationPoint }>(
      `/api/maps/reverse-geocode?lat=${latitude}&lng=${longitude}`,
      { auth: true },
    ),

  // Routes from a live position to the destination, for rerouting after a
  // deviation. Read-only on the server: it recomputes and returns, and touches
  // no Journey document, so a reroute cannot rewrite the record a guardian is
  // watching. `mapsConfigured: false` means the server has no Maps key and the
  // caller should keep navigating the original route rather than show nothing.
  getDirections: (input: {
    originLat: number
    originLng: number
    destLat: number
    destLng: number
  }) =>
    request<{ routes: RouteOption[]; mapsConfigured: boolean }>(
      `/api/maps/directions${toQueryString(input)}`,
      { auth: true },
    ),

  // Current conditions at a point. `weather: null` means the upstream had
  // nothing for these coordinates — the caller shows "unavailable" rather than
  // treating it as a failure.
  getWeather: (latitude: number, longitude: number) =>
    request<{ weather: CurrentWeather | null }>(
      `/api/maps/weather?lat=${latitude}&lng=${longitude}`,
      { auth: true },
    ),

  // ==========================================
  // AI Safety Intelligence
  // ==========================================

  // Pre-journey risk analysis. Creates nothing — safe to call repeatedly.
  analyzeJourneyRisk: (input: {
    startLocation: LocationPoint
    destination: LocationPoint
    travelMode?: TravelMode
  }) =>
    request<{ analysis: JourneyRiskAnalysis }>("/api/ai/journey-risk", {
      method: "POST",
      body: input,
      auth: true,
    }),

  askAssistant: (question: string) =>
    request<{ reply: AssistantReply }>("/api/ai/assistant", {
      method: "POST",
      body: { question },
      auth: true,
    }),

  getJourneySummary: (journeyId: string) =>
    request<{ summary: AiJourneySummary }>(
      `/api/ai/journey/${journeyId}/summary`,
      { auth: true },
    ),

  getInsights: () =>
    request<{ insights: AiInsight[]; meta: AiMeta }>("/api/ai/insights", {
      auth: true,
    }),

  // Which AI layer is answering — shown as a live status dot in the assistant.
  getAiStatus: () =>
    request<{ ai: AiStatus }>("/api/ai/status", { auth: true }),

  guardianSignup: (input: {
    sheildId: string
    guardianName: string
    phone: string
    email?: string
    password: string
    relation: string
  }) =>
    request<{ guardian: GuardianAccount }>("/api/guardian/signup", {
      method: "POST",
      body: input,
    }),

  // Guardians sign in with phone + password and receive their own token.
  guardianLogin: (input: { phone: string; password: string }) =>
    request<{ token: string; guardian: GuardianAccount }>(
      "/api/guardian/login",
      { method: "POST", body: input },
    ),

  // A guardian may only read their own dashboard; the backend enforces it.
  getGuardianDashboard: (guardianId: string) =>
    request<GuardianDashboard>(`/api/guardian/dashboard/${guardianId}`, {
      auth: true,
      role: "guardian",
    }),

  // ==========================================
  // Notifications
  // ==========================================
  //
  // These endpoints serve both account types. Every call therefore names the
  // role whose token should sign it: the backend derives the ownership filter
  // from that token, so sending the wrong one returns a 403 rather than
  // somebody else's alerts.

  getUserNotifications: (query: NotificationQuery = {}) =>
    request<NotificationFeed>(`/api/notifications/user${toQueryString(query)}`, {
      auth: true,
    }),

  getGuardianNotifications: (query: NotificationQuery = {}) =>
    request<NotificationFeed>(
      `/api/notifications/guardian${toQueryString(query)}`,
      { auth: true, role: "guardian" },
    ),

  markNotificationRead: (id: string, role: Role = "user") =>
    request<{ notification: ServerNotification; unreadCount: number }>(
      `/api/notifications/read/${id}`,
      { method: "PUT", auth: true, role },
    ),

  markAllNotificationsRead: (role: Role = "user") =>
    request<{ updated: number; unreadCount: number }>(
      "/api/notifications/read-all",
      { method: "PUT", auth: true, role },
    ),

  deleteNotification: (id: string, role: Role = "user") =>
    request<{ notificationId: string }>(`/api/notifications/${id}`, {
      method: "DELETE",
      auth: true,
      role,
    }),

  sendNotification: (input: {
    title: string
    message: string
    type: ServerNotificationType
    audience?: "user" | "guardian"
    journeyId?: string
    actions?: NotificationAction[]
    data?: Record<string, string>
  }) =>
    request<{ delivered: number; notifications: ServerNotification[] }>(
      "/api/notifications/send",
      { method: "POST", body: input, auth: true },
    ),

  // ==========================================
  // Push registration
  // ==========================================

  registerPushToken: (
    input: { token: string; platform?: "web" | "android" | "ios" },
    role: Role = "user",
  ) =>
    request<{ registered: boolean; pushConfigured: boolean }>(
      "/api/notifications/token",
      { method: "POST", body: input, auth: true, role },
    ),

  unregisterPushToken: (token: string, role: Role = "user") =>
    request<{ removed: number }>("/api/notifications/token", {
      method: "DELETE",
      body: { token },
      auth: true,
      role,
    }),

  getNotificationStatus: (role: Role = "user") =>
    request<{ push: PushStatus; unreadCount: number }>(
      "/api/notifications/status",
      { auth: true, role },
    ),

  // ==========================================
  // Journey Timeline (Module 1)
  // ==========================================

  // Readable by the traveller AND by a guardian watching the journey, so the
  // role is a parameter rather than fixed.
  getJourneyTimeline: (journeyId: string, role: Role = "user") =>
    request<{ journeyId: string; total: number; timeline: TimelineEvent[] }>(
      `/api/journey/${journeyId}/timeline`,
      { auth: true, role },
    ),

  // Records a client-observed event. The server accepts only the whitelisted
  // types — a deviation, a checkpoint, a locally computed risk change — and
  // de-duplicates repeats within a minute, so this is safe to call from a GPS
  // loop. Returns `event: null` when the call was de-duplicated.
  addTimelineEvent: (
    journeyId: string,
    input: {
      type: ClientTimelineEventType
      title?: string
      description?: string
      severity?: "info" | "success" | "warning" | "danger"
      latitude?: number
      longitude?: number
      address?: string
      meta?: Record<string, string>
    },
  ) =>
    request<{ event: TimelineEvent | null }>(`/api/journey/${journeyId}/timeline`, {
      method: "POST",
      body: input,
      auth: true,
    }),

  // ==========================================
  // Journey Summary (Modules 2, 3, 7)
  // ==========================================
  //
  // One endpoint behind the summary screen, the insights list and the exported
  // report, so the three can never disagree on a number.
  getJourneyFullSummary: (journeyId: string) =>
    request<{ summary: JourneySummary }>(`/api/journey/${journeyId}/summary`, {
      auth: true,
    }),

  // ==========================================
  // Incidents (Modules 4, 5)
  // ==========================================

  getIncidentCategories: () =>
    request<{ categories: IncidentCategoryMeta[]; statuses: string[] }>(
      "/api/incidents/categories",
      { auth: true },
    ),

  reportIncident: (input: {
    category: IncidentCategory
    description?: string
    latitude: number
    longitude: number
    address?: string
    anonymous?: boolean
    journeyId?: string
    occurredAt?: string
    attachments?: { kind: "image" | "audio"; url: string }[]
    // Ids returned by uploadMedia. Ownership is verified server-side.
    media?: string[]
  }) =>
    request<{ incident: Incident }>("/api/incidents", {
      method: "POST",
      body: input,
      auth: true,
    }),

  // The community safety map. Returns everyone's reports near a point;
  // anonymous ones never carry an author.
  getIncidentMap: (query: {
    lat?: number
    lng?: number
    radius?: number
    categories?: IncidentCategory[]
    days?: number
    limit?: number
  } = {}) =>
    request<IncidentMapResult>(
      `/api/incidents/map${toQueryString({
        ...query,
        categories: query.categories?.length ? query.categories.join(",") : undefined,
      })}`,
      { auth: true },
    ),

  getMyIncidents: () =>
    request<{ total: number; incidents: Incident[] }>("/api/incidents/mine", {
      auth: true,
    }),

  getJourneyIncidents: (journeyId: string) =>
    request<{ total: number; incidents: Incident[] }>(
      `/api/incidents/journey/${journeyId}`,
      { auth: true },
    ),

  voteIncident: (id: string, vote: "confirm" | "dispute") =>
    request<{ incident: Incident }>(`/api/incidents/${id}/vote`, {
      method: "PUT",
      body: { vote },
      auth: true,
    }),

  resolveIncident: (id: string) =>
    request<{ incident: Incident }>(`/api/incidents/${id}/resolve`, {
      method: "PUT",
      auth: true,
    }),

  deleteIncident: (id: string) =>
    request<{ incidentId: string }>(`/api/incidents/${id}`, {
      method: "DELETE",
      auth: true,
    }),

  // ==========================================
  // Personal Safety Analytics (Module 6)
  // ==========================================

  getSafetyAnalytics: (days?: number) =>
    request<{ analytics: SafetyAnalytics }>(
      `/api/user/analytics/safety${days ? `?days=${days}` : ""}`,
      { auth: true },
    ),

  // ==========================================
  // Media (Modules 1 & 2)
  // ==========================================

  getMediaConfig: () =>
    request<MediaConfig>("/api/media/config", { auth: true }),

  // Uploads one file with progress. Uses XHR rather than fetch because fetch
  // still has no upload-progress event, and a photo on a phone connection
  // needs a progress bar — a spinner that sits there for thirty seconds reads
  // as a hang.
  uploadMedia: (
    file: File,
    { onProgress, signal }: {
      onProgress?: (percent: number) => void
      signal?: AbortSignal
    } = {},
  ) =>
    uploadWithProgress<{ media: UploadedMedia; duplicate: boolean }>(
      "/api/media/upload",
      file,
      { onProgress, signal },
    ),

  getMyMedia: () =>
    request<{ total: number; media: UploadedMedia[] }>("/api/media/mine", {
      auth: true,
    }),

  // Audio duration comes from the browser, which has already decoded the file
  // to play it. Determining it server-side would mean shipping a decoder.
  setMediaDuration: (id: string, durationSeconds: number) =>
    request<{ media: UploadedMedia }>(`/api/media/${id}/duration`, {
      method: "PUT",
      body: { durationSeconds },
      auth: true,
    }),

  deleteMedia: (id: string) =>
    request<{ mediaId: string }>(`/api/media/${id}`, {
      method: "DELETE",
      auth: true,
    }),

  // ==========================================
  // Community verification (Module 4)
  // ==========================================

  addIncidentComment: (
    id: string,
    input: { body: string; anonymous?: boolean },
  ) =>
    request<{ incident: Incident }>(`/api/incidents/${id}/comments`, {
      method: "POST",
      body: input,
      auth: true,
    }),

  deleteIncidentComment: (id: string, commentId: string) =>
    request<{ incident: Incident }>(
      `/api/incidents/${id}/comments/${commentId}`,
      { method: "DELETE", auth: true },
    ),

  // ==========================================
  // Admin: moderation (Module 3)
  // ==========================================
  //
  // Every one of these 403s for a non-admin account. The check is against the
  // database, not a token claim, so revoking privilege takes effect at once.

  getAdminMeta: () =>
    request<{
      moderationStatuses: { value: ModerationStatus; label: string; tone: string }[]
      verificationScores: { value: VerificationScore; label: string; tone: string; hint: string }[]
      actions: ModerationAction[]
      reasonRequired: ModerationAction[]
      admin: { id: string; name: string }
    }>("/api/admin/meta", { auth: true }),

  getModerationQueue: (query: {
    status?: ModerationStatus
    category?: IncidentCategory
    limit?: number
    skip?: number
  } = {}) =>
    request<ModerationQueue>(
      `/api/admin/moderation/queue${toQueryString(query)}`,
      { auth: true },
    ),

  moderateIncident: (
    id: string,
    input: { action: ModerationAction; reason?: string; duplicateOf?: string },
  ) =>
    request<{
      incident?: Incident
      deleted?: boolean
      log: ModerationLogEntry
    }>(`/api/admin/moderation/${id}/action`, {
      method: "POST",
      body: input,
      auth: true,
    }),

  moderateComment: (
    id: string,
    commentId: string,
    input: { hidden: boolean; reason?: string },
  ) =>
    request<{ incident: Incident; log: ModerationLogEntry }>(
      `/api/admin/moderation/${id}/comment/${commentId}`,
      { method: "PUT", body: input, auth: true },
    ),

  getIncidentModerationLog: (id: string) =>
    request<{ total: number; log: ModerationLogEntry[] }>(
      `/api/admin/moderation/${id}/log`,
      { auth: true },
    ),

  getModerationLog: (limit?: number) =>
    request<{ total: number; log: ModerationLogEntry[] }>(
      `/api/admin/moderation/log${limit ? `?limit=${limit}` : ""}`,
      { auth: true },
    ),

  // ==========================================
  // Admin: analytics (Module 7)
  // ==========================================

  getAdminAnalytics: (query: {
    granularity?: "daily" | "weekly" | "monthly"
    days?: number
  } = {}) =>
    request<{ analytics: AdminAnalytics }>(
      `/api/admin/analytics${toQueryString(query)}`,
      { auth: true },
    ),
}

// ==========================================
// Upload transport
// ==========================================
//
// XHR, not fetch: fetch has no upload-progress event, and a multi-megabyte
// photo over a phone connection needs a real progress bar rather than an
// indeterminate spinner.
//
// Errors are normalised into the same ApiError the rest of the client throws,
// so callers handle upload failures exactly like any other API failure.
function uploadWithProgress<T>(
  path: string,
  file: File,
  {
    onProgress,
    signal,
  }: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const form = new FormData()
    form.append("file", file)

    const xhr = new XMLHttpRequest()
    xhr.open("POST", `${API_BASE}${path}`)

    const token = getToken()
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`)

    // Content-Type is deliberately NOT set: the browser must add it itself so
    // the multipart boundary is included. Setting it manually breaks parsing.

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || !onProgress) return
      onProgress(Math.round((event.loaded / event.total) * 100))
    }

    xhr.onload = () => {
      let payload: { success?: boolean; message?: string; errors?: string[] } | null = null
      try {
        payload = JSON.parse(xhr.responseText)
      } catch {
        payload = null
      }

      if (xhr.status >= 200 && xhr.status < 300 && payload?.success !== false) {
        resolve(payload as T)
        return
      }

      if (xhr.status === 401) {
        clearAuth()
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(UNAUTHORIZED_EVENT, { detail: { role: "user" } }),
          )
        }
      }

      reject(
        new ApiError(
          payload?.message || "Upload failed. Please try again.",
          xhr.status,
          payload?.errors,
        ),
      )
    }

    xhr.onerror = () =>
      reject(new ApiError("Can't reach the SHEild server. Check your connection.", 0))

    xhr.ontimeout = () => reject(new ApiError("The upload timed out.", 0))

    xhr.onabort = () => reject(new ApiError("Upload cancelled.", 0))

    if (signal) {
      if (signal.aborted) {
        xhr.abort()
        return
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true })
    }

    xhr.send(form)
  })
}

type Role = "user" | "guardian"

export type NotificationQuery = {
  limit?: number
  skip?: number
  status?: "unread" | "read"
  type?: ServerNotificationType
  category?: string
}

// Drops undefined entries so an unset filter never becomes "?status=undefined".
function toQueryString(query: Record<string, unknown>): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue
    params.set(key, String(value))
  }

  const serialised = params.toString()
  return serialised ? `?${serialised}` : ""
}

// Turns any thrown value into a message safe to render.
export function toErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return "Something went wrong. Please try again."
}
