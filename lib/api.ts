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
  Guardian,
  GuardianAccount,
  GuardianDashboard,
  Journey,
  JourneyRiskAnalysis,
  LocationPoint,
  MonthlyAnalytics,
  SafetySummary,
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

  updateLocation: (input: { journeyId: string; currentLocation: LocationPoint }) =>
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
}

// Turns any thrown value into a message safe to render.
export function toErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return "Something went wrong. Please try again."
}
