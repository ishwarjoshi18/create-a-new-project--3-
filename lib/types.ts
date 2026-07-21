// Shapes returned by the SHEild backend.
// Optional fields are those a user document may not have until the Safety
// Intelligence backfill has run.

export type Badge = {
  code: string
  name: string
  unlockedAt: string
}

export type JourneyStats = {
  totalJourneys: number
  completedJourneys: number
  emergencyJourneys: number
  cancelledJourneys: number
  nightJourneys: number
  totalDistanceMeters: number
  totalDurationSeconds: number
  averageJourneyDurationSeconds: number
}

export type User = {
  _id: string
  sheildId: string
  fullName: string
  email: string
  phone: string
  guardianIds: string[]
  isVerified: boolean
  createdAt?: string

  trustScore?: number
  safetyLevel?: string
  safetyBadge?: string
  safetyStreak?: number
  longestSafetyStreak?: number
  currentDayStreak?: number
  longestDayStreak?: number
  totalSafeJourneys?: number
  emergencyCount?: number
  lastSafeJourney?: string
  badges?: Badge[]
  stats?: JourneyStats
}

export type LocationPoint = {
  latitude: number
  longitude: number
  address: string
}

// Must stay in sync with Server/constants/journey.js
export const TRAVEL_MODES = [
  "Walk",
  "Bike",
  "Car",
  "Cab",
  "Auto",
  "Bus",
  "Metro",
] as const

export type TravelMode = (typeof TRAVEL_MODES)[number]

// Must stay in sync with Server/constants/guardian.js
export const RELATIONS = [
  "Mother",
  "Father",
  "Sister",
  "Brother",
  "Daughter",
  "Son",
  "Spouse",
  "Partner",
  "Friend",
  "Relative",
  "Colleague",
  "Neighbour",
  "Other",
] as const

export type Relation = (typeof RELATIONS)[number]

export type Guardian = {
  _id: string
  guardianId: string
  guardianName: string
  relation: string
  phone: string
  email: string
  isRegistered: boolean
  createdAt?: string
}

// ==========================================
// AI Safety Intelligence
// ==========================================

export type AiMeta = {
  aiGenerated: boolean
  provider: string
  llmEnabled: boolean
}

export type RiskReason = {
  label: string
  detail: string
}

export type JourneyRiskAnalysis = {
  riskLevel: "Low" | "Medium" | "High"
  riskScore: number
  confidence: number
  headline: string
  reasons: RiskReason[]
  positives: RiskReason[]
  recommendations: string[]
  tips: string[]
  distanceMeters: number
  weather: { description: string; temperatureC: number | null } | null
  context: {
    timeOfDay: string
    dayOfWeek: string
    travelMode: string | null
    weather: string | null
    guardianCount: number
  }
  meta: AiMeta
}

export type AssistantReply = {
  answer: string
  intent: string
  isEmergency: boolean
  meta: AiMeta
}

export type AiJourneySummary = {
  journeyId: string
  headline: string
  distance: string
  distanceMeters: number
  duration: string
  durationSeconds: number
  travelMode: string | null
  risk: string
  status: string
  hadEmergency: boolean
  route: { from: string; to: string }
  startedAt: string
  timeOfDay: string
  dayOfWeek: string
  good: string[]
  suggestions: string[]
  meta: AiMeta
}

export type AiInsight = {
  type: "warning" | "suggestion" | "positive" | "pattern"
  priority: number
  title: string
  detail: string
  action?: { label: string; href: string }
}

export type TravelModeStat = {
  travelMode: string
  journeys: number
  safeJourneys: number
  emergencyJourneys: number
  distanceMeters: number
  percentage: number
}

export type NearbyPlace = {
  name: string
  address: string
  latitude: number | null
  longitude: number | null
}

// One signposted maneuver from the Directions API.
//
// Turn-by-turn previously had to infer every turn from the overview polyline's
// geometry, which cannot distinguish a signposted junction from a bend and
// never knows a street name. `maneuver` is Google's own code and is empty on
// steps that are simply "continue".
export type RouteStep = {
  instruction: string
  maneuver: string
  distanceMeters: number
  durationSeconds: number
  startLat: number | null
  startLng: number | null
  endLat: number | null
  endLng: number | null
  polyline: string
}

export type RouteOption = {
  routeIndex: number
  distance: string
  duration: string
  distanceValue: number
  durationValue: number
  polyline: string
  startAddress: string
  endAddress: string
  safetyScore: number
  riskLevel: string

  // Live conditions. Present only when Directions returned a traffic model
  // (driving mode, supported region). Zero means "not reported", NOT "no
  // delay" — fall back to durationValue.
  trafficDuration?: string
  trafficDurationValue?: number
  trafficDelaySeconds?: number

  // Google's own label for the route, e.g. "via NH 48".
  summary?: string

  steps?: RouteStep[]
}

export type Journey = {
  _id: string
  userId: string
  guardianIds: string[]
  startLocation: LocationPoint
  destination: LocationPoint
  currentLocation: LocationPoint
  travelMode?: TravelMode
  status: "Pending" | "Active" | "Completed" | "Emergency" | "Cancelled"
  startedAt: string
  endedAt?: string
  safeArrivalTime?: string
  isSafe: boolean
  isEmergency: boolean
  hadEmergency: boolean
  safeArrivalConfirmed: boolean
  emergencyTime?: string | null
  emergencyResolvedAt?: string
  routeDistance: string
  estimatedDuration: string
  safetyScore: number
  recommendedRoute: number
  riskLevel: "Low" | "Medium" | "High"
  distanceMeters: number
  durationSeconds: number
  // Traffic-aware estimate captured when the journey started. Distinct from
  // durationSeconds, which is the MEASURED duration written on completion.
  trafficDurationSeconds?: number
  trafficDelaySeconds?: number
  polyline: string
  alternativeRoutes: RouteOption[]
  nearbyPolice: NearbyPlace[]
  nearbyHospitals: NearbyPlace[]
  nearbyPetrolPumps: NearbyPlace[]
  nearbyMetroStations: NearbyPlace[]
  createdAt: string
  updatedAt: string
}

export type SafetySummary = {
  safetyLevel: string
  safetyBadge: string
  unlockedBadges: Badge[]
}

export type AnalyticsPeriod = {
  from: string
  to: string
  days: number
}

export type WeeklyAnalytics = {
  period: AnalyticsPeriod
  safeJourneysThisWeek: number
  emergencyCount: number
  currentStreak: number
  longestStreak: number
  currentDayStreak: number
  longestDayStreak: number
  trustScore: number
  safetyLevel: string
  safetyBadge: string
  badges: Badge[]
  completionRate: number
  travelModes: TravelModeStat[]
  thisWeek: {
    totalJourneys: number
    completedJourneys: number
    emergencyJourneys: number
    cancelledJourneys: number
    distanceMeters: number
    durationSeconds: number
  }
  lifetime: Partial<JourneyStats>
}

export type TrendPoint = {
  date: string
  totalJourneys: number
  safeJourneys: number
}

export type EmergencyTrendPoint = {
  date: string
  emergencyJourneys: number
}

export type MonthlyAnalytics = {
  period: AnalyticsPeriod
  journeyTrend: TrendPoint[]
  emergencyTrend: EmergencyTrendPoint[]
  safeJourneyPercentage: number
  completionRate: number
  travelModes: TravelModeStat[]
  summary: {
    totalJourneys: number
    completedJourneys: number
    safeJourneys: number
    emergencyJourneys: number
    cancelledJourneys: number
    distanceMeters: number
    durationSeconds: number
  }
  trustScore: number
  safetyLevel: string
}

// ==========================================
// Guardian Portal
// ==========================================
//
// A guardian holds their own account and token, separate from the protected
// user's. The Guardian schema binds one guardian document to exactly one
// sheildId, so a guardian dashboard resolves to a single linked user.

export type GuardianAccount = {
  guardianId: string
  guardianName: string
  relation: string
  sheildId?: string
}

export type GuardianLinkedUser = {
  fullName: string
  sheildId: string
  email: string
  phone: string
}

// One past emergency, derived server-side from `hadEmergency` — which, unlike
// isEmergency, is never reset on completion and so survives as a record.
export type EmergencyRecord = {
  journeyId: string
  startedAt: string
  emergencyTime?: string | null
  emergencyResolvedAt?: string | null
  // Null when the emergency was never marked resolved.
  resolvedInSeconds: number | null
  resolvedSafely: boolean
  from: string
  to: string
}

export type GuardianDashboard = {
  guardian: GuardianAccount
  user: GuardianLinkedUser
  activeJourney: Journey | null
  // Completed journeys, newest first. Projected server-side, so these carry
  // route and outcome fields but not the full nearby-places arrays.
  recentJourneys?: Journey[]
  emergencyHistory?: EmergencyRecord[]
}

// Reported by GET /api/ai/status. The deterministic engine always answers,
// so `alwaysAvailable` is true even when no LLM provider is configured.
export type AiStatus = {
  provider?: string
  llmEnabled?: boolean
  model?: string
  features?: {
    journeyRisk: boolean
    assistant: boolean
    journeySummary: boolean
    insights: boolean
  }
  alwaysAvailable?: boolean
}
