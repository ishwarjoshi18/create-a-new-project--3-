import { useState } from 'react'
import {
  MapPin,
  ShieldCheck,
  Users,
  Heart,
  Navigation,
  Flag,
} from 'lucide-react'
import { cn } from '@/lib/utils'

const guardians = [
  { angle: -90, label: 'Mom', icon: Heart },
  { angle: -18, label: 'Best Friend', icon: Users },
  { angle: 54, label: 'Sister', icon: Heart },
  { angle: 126, label: 'Roommate', icon: Users },
  { angle: 198, label: 'Partner', icon: Heart },
]

export function Ecosystem() {
  const [active, setActive] = useState<number | null>(null)
  const radius = 38 // percent from center

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]">
      {/* Protection aura */}
      <div className="absolute inset-[8%] rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.28),transparent_70%)] blur-2xl" />
      <div className="absolute inset-[2%] animate-[spin_40s_linear_infinite] rounded-full border border-primary/15" />
      <div className="absolute inset-[16%] animate-[spin_28s_linear_infinite_reverse] rounded-full border border-secondary/15" />

      {/* Connection lines + safe route pathway */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full"
      >
        {guardians.map((g, i) => {
          const rad = (g.angle * Math.PI) / 180
          const x = 50 + Math.cos(rad) * radius
          const y = 50 + Math.sin(rad) * radius
          return (
            <line
              key={i}
              x1="50"
              y1="50"
              x2={x}
              y2={y}
              stroke="url(#lineGrad)"
              strokeWidth="0.4"
              strokeDasharray="1.5 1.5"
              className={cn(
                'transition-opacity duration-500',
                active === null || active === i
                  ? 'opacity-80'
                  : 'opacity-25',
              )}
            />
          )
        })}

        {/* Safe route pathway: start -> core -> destination */}
        <path
          d="M 14 86 Q 30 58 50 50 T 86 16"
          fill="none"
          stroke="url(#routeGrad)"
          strokeWidth="1"
          strokeLinecap="round"
          strokeDasharray="3 4"
          className="animate-dash"
        />

        <defs>
          <linearGradient id="lineGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
          <linearGradient id="routeGrad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#C084FC" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>
      </svg>

      {/* Live location pulse (journey start) */}
      <Marker
        x={14}
        y={86}
        tone="secondary"
        icon={Navigation}
        label="Live location"
        pulse
      />

      {/* Safe destination marker */}
      <Marker x={86} y={16} tone="accent" icon={Flag} label="Safe arrival" />

      {/* Guardian Circle nodes */}
      {guardians.map((g, i) => {
        const rad = (g.angle * Math.PI) / 180
        const x = 50 + Math.cos(rad) * radius
        const y = 50 + Math.sin(rad) * radius
        const Icon = g.icon
        return (
          <button
            key={i}
            type="button"
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            className="group absolute -translate-x-1/2 -translate-y-1/2 animate-float"
            style={{
              left: `${x}%`,
              top: `${y}%`,
              animationDelay: `${i * 0.6}s`,
              animationDuration: `${7 + i}s`,
            }}
            aria-label={`Guardian: ${g.label}`}
          >
            <span className="flex size-12 items-center justify-center rounded-2xl glass ring-1 ring-primary/30 transition-all duration-300 group-hover:scale-110 group-hover:ring-secondary sm:size-14">
              <Icon className="size-5 text-secondary sm:size-6" />
            </span>
            <span
              className={cn(
                'pointer-events-none absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground ring-1 ring-border transition-opacity duration-300',
                active === i ? 'opacity-100' : 'opacity-0',
              )}
            >
              {g.label}
            </span>
          </button>
        )
      })}

      {/* Central glowing SHEild core */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div className="relative flex size-24 items-center justify-center sm:size-28">
          <span className="absolute inset-0 rounded-full bg-primary/40 blur-xl" />
          <span className="absolute inset-0 animate-pulse-ring rounded-full border border-secondary/60" />
          <span
            className="absolute inset-0 animate-pulse-ring rounded-full border border-accent/50"
            style={{ animationDelay: '1.5s' }}
          />
          <span className="relative flex size-20 items-center justify-center rounded-full bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_40px_-4px_rgba(168,85,247,0.9)] sm:size-24">
            <ShieldCheck className="size-9 text-primary-foreground sm:size-10" />
          </span>
        </div>
      </div>
    </div>
  )
}

function Marker({
  x,
  y,
  tone,
  icon: Icon,
  label,
  pulse = false,
}: {
  x: number
  y: number
  tone: 'secondary' | 'accent'
  icon: typeof MapPin
  label: string
  pulse?: boolean
}) {
  return (
    <div
      className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
      style={{ left: `${x}%`, top: `${y}%` }}
    >
      <div className="relative flex flex-col items-center gap-1.5">
        {pulse && (
          <span
            className={cn(
              'absolute -top-1 size-10 animate-pulse-ring rounded-full',
              tone === 'secondary'
                ? 'border border-secondary/70'
                : 'border border-accent/70',
            )}
          />
        )}
        <span
          className={cn(
            'relative flex size-10 items-center justify-center rounded-full ring-1',
            tone === 'secondary'
              ? 'bg-secondary/20 ring-secondary/60'
              : 'bg-accent/20 ring-accent/60',
          )}
        >
          <Icon
            className={cn(
              'size-4',
              tone === 'secondary' ? 'text-secondary' : 'text-accent',
            )}
          />
        </span>
        <span className="rounded-full bg-card/80 px-2 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border">
          {label}
        </span>
      </div>
    </div>
  )
}
