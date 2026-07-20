import {
  Footprints,
  Bike,
  Car,
  CarFront,
  CarTaxiFront,
  Bus,
  TrainFront,
  Navigation,
} from "lucide-react"

// Shared travel-mode presentation so the selector, live tracking, history and
// analytics all render a mode identically.

const ICONS: Record<string, typeof Footprints> = {
  Walk: Footprints,
  Bike: Bike,
  Car: Car,
  Cab: CarTaxiFront,
  Auto: CarFront,
  Bus: Bus,
  Metro: TrainFront,
}

export function TravelModeIcon({
  mode,
  className = "size-3.5",
}: {
  mode?: string
  className?: string
}) {
  const Icon = (mode && ICONS[mode]) || Navigation
  return <Icon className={className} />
}

// Compact pill used alongside journey details.
export function TravelModeBadge({ mode }: { mode?: string }) {
  if (!mode) return null

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-primary/40">
      <TravelModeIcon mode={mode} />
      {mode}
    </span>
  )
}
