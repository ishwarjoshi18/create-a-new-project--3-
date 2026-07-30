// Dashboard cards.
//
// The panels that answer "what is going on right now" without making the user
// open four screens: the weather she is about to walk into, what the community
// has reported around her, where she has been lately, and whether the AI layer
// is actually answering.
//
// Every card is loaded independently by the page and every one renders a real
// empty and loading state, because a dashboard that shows a plausible number
// while its data is still in flight is worse than one that shows a skeleton.

import { memo } from "react"
import { Link } from "react-router-dom"
import {
  AlertTriangle,
  Bot,
  ChevronRight,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Cloud,
  MapPin,
  ShieldAlert,
  Sun,
  Thermometer,
  Wind,
  Clock,
  Route as RouteIcon,
  Siren,
  CheckCircle2,
} from "lucide-react"

import { TravelModeIcon } from "@/components/sheild/travel-mode"
import { CardSkeleton } from "@/components/sheild/states"
import { formatDistance, formatDuration } from "@/lib/geo"
import { incidentAge, incidentCategory } from "@/lib/incidents"
import { cn } from "@/lib/utils"
import type { AiStatus, CurrentWeather, Incident, Journey } from "@/lib/types"

// ==========================================
// Shared shell
// ==========================================

export function DashboardCard({
  title,
  icon,
  action,
  children,
  className,
}: {
  title: string
  icon: React.ReactNode
  action?: { label: string; href: string }
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        "flex flex-col rounded-2xl glass p-5 transition-colors duration-300 hover:border-primary/30",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <span className="text-secondary">{icon}</span>
          {title}
        </h2>

        {action && (
          <Link
            to={action.href}
            className="inline-flex shrink-0 items-center gap-0.5 text-[0.68rem] font-medium text-secondary transition-colors hover:text-foreground"
          >
            {action.label}
            <ChevronRight className="size-3" />
          </Link>
        )}
      </header>

      <div className="mt-4 flex-1">{children}</div>
    </section>
  )
}

function CardEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-border bg-input/15 px-3.5 py-4 text-xs leading-relaxed text-muted-foreground">
      {children}
    </p>
  )
}

// ==========================================
// Weather
// ==========================================

// WMO severity bands, as returned by the backend's own describeCode.
function weatherIcon(weather: CurrentWeather) {
  const text = weather.description.toLowerCase()

  if (/thunder/.test(text)) return <CloudLightning className="size-7" />
  if (/snow/.test(text)) return <CloudSnow className="size-7" />
  if (/fog/.test(text)) return <CloudFog className="size-7" />
  if (/drizzle/.test(text)) return <CloudDrizzle className="size-7" />
  if (/rain|shower/.test(text)) return <CloudRain className="size-7" />
  if (/overcast|cloud/.test(text)) return <Cloud className="size-7" />
  return <Sun className="size-7" />
}

const WEATHER_TONE = [
  "text-emerald-300",
  "text-secondary",
  "text-amber-300",
  "text-rose-300",
]

export const WeatherCard = memo(function WeatherCard({
  weather,
  place,
  loading,
}: {
  weather: CurrentWeather | null
  place: string | null
  loading: boolean
}) {
  if (loading) return <CardSkeleton className="h-40" />

  return (
    <DashboardCard title="Weather" icon={<Cloud className="size-4" />}>
      {!weather ? (
        <CardEmpty>
          Conditions are unavailable for your location right now. SHEild reads
          weather from Open-Meteo and shows nothing rather than guessing.
        </CardEmpty>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <span
              className={cn(
                "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/30",
                WEATHER_TONE[Math.min(3, Math.max(0, weather.severity))],
              )}
            >
              {weatherIcon(weather)}
            </span>

            <div className="min-w-0">
              <p className="text-2xl font-semibold tracking-tight text-foreground">
                {weather.temperatureC != null
                  ? `${Math.round(weather.temperatureC)}°C`
                  : "—"}
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {weather.description}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[0.68rem] text-muted-foreground">
            {weather.windSpeedKph != null && (
              <span className="inline-flex items-center gap-1">
                <Wind className="size-3 text-secondary" />
                {Math.round(weather.windSpeedKph)} km/h
              </span>
            )}
            {weather.precipitationMm != null && (
              <span className="inline-flex items-center gap-1">
                <CloudRain className="size-3 text-secondary" />
                {weather.precipitationMm} mm
              </span>
            )}
            {weather.severity >= 2 && (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <Thermometer className="size-3" />
                Allow extra time
              </span>
            )}
          </div>

          {place && (
            <p className="mt-3 inline-flex items-center gap-1 truncate text-[0.65rem] text-muted-foreground">
              <MapPin className="size-3 shrink-0" />
              <span className="truncate">{place}</span>
            </p>
          )}
        </>
      )}
    </DashboardCard>
  )
})

// ==========================================
// AI status
// ==========================================

export const AiStatusCard = memo(function AiStatusCard({
  status,
  loading,
}: {
  status: AiStatus | null
  loading: boolean
}) {
  if (loading) return <CardSkeleton className="h-40" />

  // "Rule-based" is not a degraded state and is not presented as one: the
  // deterministic layer is what answers when no LLM is configured, and it
  // answers correctly. What matters is that the user can tell which is which.
  const live = !!status?.llmEnabled

  return (
    <DashboardCard
      title="AI status"
      icon={<Bot className="size-4" />}
      action={{ label: "Ask", href: "/assistant" }}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "relative flex size-2.5 shrink-0 rounded-full",
            live ? "bg-emerald-400" : "bg-secondary",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "absolute inline-flex size-full animate-ping rounded-full opacity-75 motion-reduce:animate-none",
              live ? "bg-emerald-400" : "bg-secondary",
            )}
          />
        </span>

        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-foreground">
            {live ? "Language model connected" : "Rule-based intelligence"}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {status?.provider
              ? `Answering via ${status.provider}`
              : "Answering from SHEild's own deterministic engine"}
          </p>
        </div>
      </div>

      <p className="mt-4 text-[0.68rem] leading-relaxed text-muted-foreground">
        {live
          ? "Risk analysis, journey summaries and the assistant are being written by a language model, grounded in your own journey data."
          : "Every rating and summary is produced by SHEild's published rules, so each one can be traced to the signal that caused it. No language model is configured."}
      </p>
    </DashboardCard>
  )
})

// ==========================================
// Nearby reports
// ==========================================

export const NearbyReportsCard = memo(function NearbyReportsCard({
  incidents,
  loading,
  located,
}: {
  incidents: Incident[]
  loading: boolean
  located: boolean
}) {
  if (loading) return <CardSkeleton className="h-56" />

  return (
    <DashboardCard
      title="Nearby reports"
      icon={<ShieldAlert className="size-4" />}
      action={{ label: "Map", href: "/community-map" }}
    >
      {incidents.length === 0 ? (
        <CardEmpty>
          {located
            ? "Nothing has been reported around you recently. That is good news — and you can be the first to flag something you spot."
            : "Location is unavailable, so SHEild can't tell what has been reported around you. Allow location access to see this."}
        </CardEmpty>
      ) : (
        <ul className="space-y-2">
          {incidents.slice(0, 4).map((incident) => {
            const category = incidentCategory(incident.category)

            return (
              <li key={incident._id}>
                <Link
                  to="/community-map"
                  className="flex items-start gap-2.5 rounded-xl border border-border bg-input/20 px-3 py-2.5 transition-colors hover:bg-input/35"
                >
                  <span
                    aria-hidden="true"
                    className="mt-1 size-2.5 shrink-0 rounded-full ring-2 ring-white/20"
                    style={{ background: category.color }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-foreground">
                      {category.label}
                    </span>
                    <span className="mt-0.5 block truncate text-[0.65rem] text-muted-foreground">
                      {incidentAge(incident.occurredAt)}
                      {incident.location.address && ` · ${incident.location.address}`}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      {incidents.length > 4 && (
        <p className="mt-2.5 text-[0.65rem] text-muted-foreground">
          {incidents.length - 4} more on the community map.
        </p>
      )}
    </DashboardCard>
  )
})

// ==========================================
// Recent journeys
// ==========================================

export const RecentJourneysCard = memo(function RecentJourneysCard({
  journeys,
  loading,
}: {
  journeys: Journey[]
  loading: boolean
}) {
  if (loading) return <CardSkeleton className="h-56" />

  const recent = journeys
    .filter((journey) => journey.status !== "Active")
    .slice(0, 4)

  return (
    <DashboardCard
      title="Recent journeys"
      icon={<RouteIcon className="size-4" />}
      action={{ label: "History", href: "/history" }}
    >
      {recent.length === 0 ? (
        <CardEmpty>
          No completed journeys yet. Once you finish your first one it appears
          here with its route, distance and safety score.
        </CardEmpty>
      ) : (
        <ul className="space-y-2">
          {recent.map((journey) => (
            <li key={journey._id}>
              <Link
                to="/history"
                className="flex items-center gap-2.5 rounded-xl border border-border bg-input/20 px-3 py-2.5 transition-colors hover:bg-input/35"
              >
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg ring-1",
                    journey.hadEmergency
                      ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                      : "bg-primary/15 text-secondary ring-primary/40",
                  )}
                >
                  {journey.hadEmergency ? (
                    <Siren className="size-3.5" />
                  ) : (
                    <TravelModeIcon mode={journey.travelMode} className="size-3.5" />
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground">
                    {journey.destination?.address ?? "Unknown destination"}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.65rem] text-muted-foreground">
                    {journey.startedAt && (
                      <span>
                        {new Date(journey.startedAt).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                        })}
                      </span>
                    )}
                    {journey.distanceMeters > 0 && (
                      <span>{formatDistance(journey.distanceMeters)}</span>
                    )}
                    {journey.durationSeconds > 0 && (
                      <span>{formatDuration(journey.durationSeconds)}</span>
                    )}
                  </span>
                </span>

                {journey.safeArrivalConfirmed && (
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </DashboardCard>
  )
})

// ==========================================
// Upcoming / active journey
// ==========================================

/**
 * The journey currently running, and when it is expected to end.
 *
 * `expectedArrivalAt` is maintained by the backend's reminder sweep, so
 * "running late" here is the same fact the server escalates on rather than a
 * second opinion computed in the browser. When the backend has not set one,
 * the card says so instead of estimating.
 */
export const UpcomingJourneyCard = memo(function UpcomingJourneyCard({
  journey,
  loading,
}: {
  journey: Journey | null
  loading: boolean
}) {
  if (loading) return <CardSkeleton className="h-44" />

  if (!journey) {
    return (
      <DashboardCard
        title="Upcoming journey"
        icon={<Clock className="size-4" />}
        action={{ label: "Plan", href: "/start-journey" }}
      >
        <CardEmpty>
          Nothing scheduled. Start a journey and your guardian circle is alerted
          automatically, with a check-in reminder if you run late.
        </CardEmpty>
      </DashboardCard>
    )
  }

  const expected = journey.expectedArrivalAt
    ? new Date(journey.expectedArrivalAt)
    : null
  const late = expected ? Date.now() > expected.getTime() : false

  // Reflects whatever travel mode the user actually picked when starting this
  // journey ("Walk" reads as "Walking" here so the title reads naturally).
  // A journey created before travelMode existed has none — the title then
  // falls back to its original, un-suffixed form.
  const travelLabel =
    journey.travelMode === "Walk" ? "Walking" : journey.travelMode

  return (
    <DashboardCard
      title={travelLabel ? `Journey in progress (By ${travelLabel})` : "Journey in progress"}
      icon={<Clock className="size-4" />}
      action={{ label: "Track", href: "/live-tracking" }}
    >
      <p className="truncate text-sm font-medium text-foreground">
        {journey.destination?.address ?? "Destination not recorded"}
      </p>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">
        from {journey.startLocation?.address ?? "Unknown start"}
      </p>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {expected ? (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ring-1",
              late
                ? "bg-amber-400/10 text-amber-300 ring-amber-400/45"
                : "bg-secondary/10 text-secondary ring-secondary/40",
            )}
          >
            {late ? <AlertTriangle className="size-3" /> : <Clock className="size-3" />}
            {late ? "Past expected arrival · " : "Due "}
            {expected.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/30 px-2.5 py-1 text-[0.68rem] text-muted-foreground ring-1 ring-border">
            <Clock className="size-3" />
            No arrival estimate recorded
          </span>
        )}

        {journey.status === "Emergency" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-1 text-[0.68rem] font-semibold text-rose-300 ring-1 ring-rose-500/45">
            <Siren className="size-3" />
            Emergency active
          </span>
        )}
      </div>
    </DashboardCard>
  )
})
