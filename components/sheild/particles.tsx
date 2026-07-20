import { useMemo } from 'react'

type Particle = {
  left: string
  top: string
  size: number
  duration: string
  delay: string
  opacity: number
  color: string
}

export function Particles({ count = 28 }: { count?: number }) {
  const particles = useMemo<Particle[]>(() => {
    const colors = ['#A855F7', '#C084FC', '#EC4899', '#FFFFFF']
    // Deterministic pseudo-random so SSR and client match.
    const rand = (seed: number) => {
      const x = Math.sin(seed * 99.123) * 43758.5453
      return x - Math.floor(x)
    }
    return Array.from({ length: count }, (_, i) => ({
      left: `${rand(i + 1) * 100}%`,
      top: `${rand(i + 11) * 100}%`,
      size: 2 + rand(i + 21) * 4,
      duration: `${7 + rand(i + 31) * 9}s`,
      delay: `${rand(i + 41) * 6}s`,
      opacity: 0.25 + rand(i + 51) * 0.5,
      color: colors[Math.floor(rand(i + 61) * colors.length)],
    }))
  }, [count])

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {particles.map((p, i) => (
        <span
          key={i}
          className="absolute rounded-full animate-float"
          style={{
            left: p.left,
            top: p.top,
            width: p.size,
            height: p.size,
            opacity: p.opacity,
            background: p.color,
            boxShadow: `0 0 ${p.size * 3}px ${p.color}`,
            animationDuration: p.duration,
            animationDelay: p.delay,
          }}
        />
      ))}
    </div>
  )
}
