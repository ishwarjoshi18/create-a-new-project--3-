import { ShieldCheck, Route, Users, BellRing } from 'lucide-react'
import { Reveal } from './reveal'

const reasons = [
  {
    icon: ShieldCheck,
    title: 'Prevention First',
    text: 'Confidence begins long before an emergency. SHEild guides safer choices from the very first step.',
  },
  {
    icon: Route,
    title: 'Smart Route Guidance',
    text: 'Thoughtful, well-lit and well-travelled routes suggested for every journey, day or night.',
  },
  {
    icon: Users,
    title: 'Guardian Circle',
    text: 'The people who care about you stay gently in the loop, ready to support whenever needed.',
  },
  {
    icon: BellRing,
    title: 'Emergency Support',
    text: 'If something ever feels off, help is one calm tap or word away, instantly.',
  },
]

export function WhySheild() {
  return (
    <section className="relative px-4 py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-secondary">
            Why SHEild
          </p>
          <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
            Built around care, not fear
          </h2>
          <p className="mt-4 text-pretty text-muted-foreground">
            A supportive companion designed to make everyday journeys feel
            calmer, lighter and more confident.
          </p>
        </Reveal>

        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {reasons.map((reason, i) => (
            <Reveal
              key={reason.title}
              delay={i * 80}
              className="group h-full rounded-3xl glass p-6 transition-all duration-500 hover:-translate-y-1.5 hover:ring-1 hover:ring-secondary/40"
            >
              <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30 transition-colors duration-300 group-hover:bg-primary/25">
                <reason.icon className="size-6 text-secondary" />
              </span>
              <h3 className="mt-5 text-lg font-semibold">{reason.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {reason.text}
              </p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
