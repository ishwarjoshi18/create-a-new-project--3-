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

// Current conditions from Open-Meteo, via GET /api/maps/weather.
// `severity` is the WMO code's own 0-3 band: 0 clear, 3 severe.
export type CurrentWeather = {
  description: string
  severity: number
  temperatureC: number | null
  precipitationMm: number | null
  windSpeedKph: number | null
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
  // Safety check-in scheduling state, maintained by the backend reminder
  // sweep. Read-only from the client's point of view.
  expectedArrivalAt?: string | null
  lastSafetyCheckAt?: string | null
  lastSafeConfirmationAt?: string | null
  safetyCheckCount?: number
  missedCheckinNotifiedAt?: string | null
  arrivalReminderSentAt?: string | null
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

// ==========================================
// Notifications
// ==========================================
//
// Mirrors Server/constants/notification.js. These strings are stored in
// MongoDB, so they must match the backend enum exactly.

export const NOTIFICATION_TYPES = [
  "sos-alert",
  "sos-resolved",
  "journey-started",
  "journey-ended",
  "safe-arrival",
  "safety-check",
  "arrival-reminder",
  "missed-checkin",
  "guardian-alert",
  "system",
] as const

export type ServerNotificationType = (typeof NOTIFICATION_TYPES)[number]

export type NotificationActionId =
  | "confirm-safe"
  | "confirm-arrival"
  | "trigger-sos"
  | "view-location"

export type NotificationAction = {
  action: NotificationActionId
  label: string
  style: "primary" | "secondary" | "danger"
}

/** One persisted notification row, as returned by the API. */
export type ServerNotification = {
  _id: string
  userId: string | null
  guardianId: string | null
  journeyId: string | null
  audience: "user" | "guardian"
  title: string
  message: string
  type: ServerNotificationType
  // Matches NotificationCategory in lib/notifications.ts.
  category: "journey" | "guardian" | "ai" | "navigation" | "emergency" | "weather"
  severity: "info" | "success" | "warning" | "danger"
  status: "unread" | "read"
  actions: NotificationAction[]
  // Flat string map: coordinates, journeyId, userName, deep link.
  data: Record<string, string>
  createdAt: string
  readAt: string | null
}

export type NotificationFeed = {
  total: number
  unreadCount: number
  count: number
  notifications: ServerNotification[]
}

export type PushStatus = {
  configured: boolean
  reason: string
}

// ==========================================
// Journey Timeline (Module 1)
// ==========================================
//
// Mirrors Server/constants/timeline.js.

export const TIMELINE_EVENT_TYPES = [
  "journey-created",
  "journey-started",
  "route-selected",
  "guardian-connected",
  "checkpoint-reached",
  "deviation-detected",
  "risk-increased",
  "ai-warning",
  "guardian-viewed",
  "sos-triggered",
  "guardian-acknowledged",
  "emergency-resolved",
  "safe-arrival",
  "journey-completed",
  "incident-reported",
] as const

export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number]

export type TimelineSeverity = "info" | "success" | "warning" | "danger"

export type TimelineEvent = {
  _id: string
  journeyId: string
  type: TimelineEventType
  title: string
  description: string
  severity: TimelineSeverity
  // A lucide-react icon name, chosen by the backend.
  icon: string
  location: LocationPoint | null
  actor: "system" | "user" | "guardian"
  actorName: string
  meta: Record<string, string>
  at: string
}

// Event types a client may post. The server rejects anything else — see
// CLIENT_REPORTABLE_EVENTS in Server/constants/timeline.js.
export type ClientTimelineEventType =
  | "checkpoint-reached"
  | "deviation-detected"
  | "risk-increased"
  | "ai-warning"
  | "route-selected"

// ==========================================
// Journey Summary (Modules 2, 3, 7)
// ==========================================

export type SummaryRecommendation = {
  kind: "timing" | "area" | "route" | "guardian" | "speed" | "incidents" | "outcome"
  tone: TimelineSeverity
  title: string
  detail: string
}

export type ScoreDeduction = {
  label: string
  points: number
}

export type SummaryRouteOption = {
  routeIndex: number
  summary: string
  distance: string
  duration: string
  safetyScore: number
  riskLevel: string
  selected: boolean
}

export type JourneySummary = {
  journey: {
    _id: string
    status: Journey["status"]
    travelMode: TravelMode | null
    from: string
    to: string
    startedAt: string
    endedAt: string | null
    arrivalTime: string | null
    expectedArrivalAt: string | null
    hadEmergency: boolean
    safeArrivalConfirmed: boolean
    polyline: string
    startLocation: LocationPoint | null
    destination: LocationPoint | null
  }

  stats: {
    distanceMeters: number
    durationSeconds: number
    estimatedDurationSeconds: number | null
    // null when nothing was recorded — rendered as "Not recorded", never 0.
    averageSpeedKmh: number | null
    averageSpeedDerivedFrom: "track" | "distance-over-duration" | null
    maxSpeedKmh: number | null
    stops: number | null
    trackRecorded: boolean
    trackSamples: number
    // Segments that survived / failed the GPS plausibility filter. Lets the UI
    // tell "no track recorded" apart from "a track that was mostly noise".
    trackUsableSegments: number
    trackDiscardedSegments: number
    deviations: number
    checkpoints: number
    aiAlerts: number
    guardianCheckIns: number
    sosCount: number
    incidentCount: number
    guardianCount: number
  }

  safety: {
    score: number
    base: number
    baseIsFallback: boolean
    deductions: ScoreDeduction[]
    rating: string
    ratingTone: TimelineSeverity
  }

  guardianResponse: {
    applicable: boolean
    acknowledged: boolean
    seconds: number | null
    guardianName?: string
  }

  selectedRoute: SummaryRouteOption | null
  alternatives: SummaryRouteOption[]

  timeline: TimelineEvent[]
  incidents: Incident[]

  narrative: string
  recommendations: SummaryRecommendation[]

  user: { fullName: string; sheildId: string } | null
}

// ==========================================
// Incidents (Modules 4, 5)
// ==========================================
//
// Mirrors Server/constants/incident.js.

export const INCIDENT_CATEGORIES = [
  "harassment",
  "suspicious-activity",
  "poor-lighting",
  "unsafe-area",
  "road-block",
  "medical-emergency",
  "accident",
  "other",
] as const

export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number]

export type IncidentStatus =
  | "reported"
  | "confirmed"
  | "verified"
  | "disputed"
  | "resolved"

export type IncidentAttachment = {
  kind: "image" | "audio"
  url: string
}

// ==========================================
// Uploaded Media (Modules 1 & 2)
// ==========================================

export type MediaKind = "image" | "audio"

// "pending" means NOT SCANNED, which is not the same as clean. The backend
// reports it honestly and the viewer surfaces it.
export type MediaScanStatus =
  | "pending"
  | "clean"
  | "infected"
  | "error"
  | "skipped"

export type UploadedMedia = {
  _id: string
  url: string
  kind: MediaKind
  mime: string
  size: number
  originalName: string
  durationSeconds: number | null
  scanStatus: MediaScanStatus
  uploadedAt: string
}

export type MediaConfig = {
  acceptedMimes: string[]
  maxImageBytes: number
  maxAudioBytes: number
  maxFilesPerRequest: number
  storage: {
    driver: string
    ready: boolean
    reason?: string
    warning?: string
  }
  scanner: {
    driver: string
    configured: boolean
    note: string
  }
}

// ==========================================
// Moderation & Verification (Modules 3 & 4)
// ==========================================

export type ModerationStatus =
  | "pending"
  | "verified"
  | "rejected"
  | "resolved"
  | "duplicate"
  | "spam"

export type ModerationAction =
  | "approve"
  | "reject"
  | "resolve"
  | "mark-duplicate"
  | "mark-spam"
  | "hide"
  | "restore"
  | "delete"

// The single label a passer-by reads off a marker. Combines the moderator
// decision (authoritative) with the community vote.
export type VerificationScore = "verified" | "likely" | "unverified" | "spam"

export type IncidentComment = {
  _id: string
  // Always null on an anonymous comment, including for its own author.
  author: string | null
  authorName: string
  anonymous: boolean
  body: string
  hidden: boolean
  isOwn: boolean
  createdAt: string
}

export type ModerationLogEntry = {
  _id: string
  incidentId: string
  moderator: string | null
  moderatorName: string
  action: ModerationAction
  fromStatus: string
  toStatus: string
  reason: string
  commentId: string | null
  incidentSnapshot: {
    category: string
    address: string
    occurredAt: string | null
  } | null
  createdAt: string
}

export type ModerationQueue = {
  total: number
  counts: Record<ModerationStatus, number>
  incidents: Incident[]
}

// ==========================================
// Admin Analytics (Module 7)
// ==========================================

export type AdminSeriesPoint = { bucket: string; count: number }

export type AdminAnalytics = {
  overview: {
    reportsToday: number
    reportsVerified: number
    reportsPending: number
    sosToday: number
    openJourneys: number
    totalUsers: number
    totalGuardians: number
    activeUsers: number
    activeWindowDays: number
    mediaCount: number
    // null when no SOS in the window was ever acknowledged — never 0, which
    // would read as an instant response.
    averageResponseSeconds: number | null
    respondedIncidents: number
    unacknowledgedSos: number
  }
  charts: {
    granularity: "daily" | "weekly" | "monthly"
    days: number
    reports: AdminSeriesPoint[]
    sos: AdminSeriesPoint[]
    journeys: AdminSeriesPoint[]
    verified: AdminSeriesPoint[]
  }
  breakdowns: {
    byCategory: { category: IncidentCategory; count: number }[]
    byModerationStatus: Record<string, number>
    guardianActivity: {
      connected: number
      viewed: number
      acknowledged: number
      total: number
    }
  }
  generatedAt: string
}

export type Incident = {
  _id: string
  category: IncidentCategory
  description: string
  location: LocationPoint
  // Legacy URL-only attachments. Retained so older reports still render;
  // new uploads land in `media`.
  attachments: IncidentAttachment[]
  // Uploaded files (Modules 1 & 2).
  media: UploadedMedia[]
  anonymous: boolean
  status: IncidentStatus
  // Modules 3 & 4. Kept separate on purpose — see Server/constants/incident.js.
  moderationStatus: ModerationStatus
  verificationScore: VerificationScore
  hidden: boolean
  comments: IncidentComment[]
  commentCount: number
  // Admin-only fields, present only when read through the moderation queue.
  moderationNote?: string
  moderatedBy?: string | null
  moderatedAt?: string | null
  duplicateOf?: string | null
  confirmations: number
  disputes: number
  viewerConfirmed: boolean
  viewerDisputed: boolean
  isOwn: boolean
  // Always null on an anonymous report, including for its own author.
  reportedBy: string | null
  journeyId: string | null
  occurredAt: string
  createdAt: string
}

export type IncidentCategoryMeta = {
  value: IncidentCategory
  label: string
  icon: string
  color: string
  severity: TimelineSeverity
}

export type IncidentMapResult = {
  total: number
  counts: Record<IncidentCategory, number>
  radiusMeters: number
  days: number
  incidents: Incident[]
}

// ==========================================
// Personal Safety Analytics (Module 6)
// ==========================================

export type SafetyAnalytics = {
  period: AnalyticsPeriod

  cards: {
    totalJourneys: number
    safeJourneys: number
    totalDistanceMeters: number
    totalDurationSeconds: number
    // null when no journey in the window carried a route score.
    averageSafetyScore: number | null
    scoredJourneys: number
    sosTriggered: number
    guardianResponses: number
    completionRate: number
    safeJourneyRate: number
  }

  guardianActivity: {
    totalResponses: number
    connected: number
    viewed: number
    acknowledged: number
  }

  longestJourney: {
    journeyId: string
    distanceMeters: number
    durationSeconds: number
    to: string
    from: string
    travelMode: TravelMode | null
    at: string
  } | null

  frequentDestination: {
    address: string
    visits: number
    lastVisit: string
  } | null

  monthlyTrend: {
    date: string
    totalJourneys: number
    safeJourneys: number
    emergencyJourneys: number
  }[]

  travelModes: TravelModeStat[]

  trustScore: number
  safetyLevel: string
  safetyBadge: string
  badges: Badge[]
  lifetime: Partial<JourneyStats>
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
