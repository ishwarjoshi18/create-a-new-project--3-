import { Quote } from 'lucide-react'
import { Reveal } from './reveal'

const testimonials = [
  {
    quote:
      'My late shifts used to worry my mom. Now she gently follows my ride home and we both sleep easier.',
    name: 'Priya S.',
    role: 'Nurse, Bengaluru',
  },
  {
    quote:
      'The SHE Score helped me choose a calmer route home from campus. It just feels considered.',
    name: 'Ananya R.',
    role: 'Student, Pune',
  },
  {
    quote:
      'Adding my closest friends to my Guardian Circle was the most reassuring thing I did this year.',
    name: 'Meera K.',
    role: 'Designer, Mumbai',
  },
  {
    quote:
      'It is not about fear. SHEild made my solo travel feel like an adventure again.',
    name: 'Tara V.',
    role: 'Photographer, Goa',
  },
  {
    quote:
      'The voice cue is brilliant. Discreet, calm, and exactly what I needed during a tense cab ride.',
    name: 'Nisha P.',
    role: 'Consultant, Delhi',
  },
  {
    quote:
      'My daughter studies in another city. The soft check-ins give our whole family peace of mind.',
    name: 'Lata D.',
    role: 'Guardian, Jaipur',
  },
]

function Card({ t }: { t: (typeof testimonials)[number] }) {
  return (
    <figure className="flex w-80 shrink-0 flex-col rounded-3xl glass p-6 sm:w-96">
      <Quote className="size-7 text-secondary/70" />
      <blockquote className="mt-4 flex-1 text-pretty text-sm leading-relaxed text-foreground/90">
        {t.quote}
      </blockquote>
      <figcaption className="mt-5 flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-primary/20 text-sm font-semibold text-secondary ring-1 ring-primary/40">
          {t.name.charAt(0)}
        </span>
        <div>
          <p className="text-sm font-semibold">{t.name}</p>
          <p className="text-xs text-muted-foreground">{t.role}</p>
        </div>
      </figcaption>
    </figure>
  )
}

function Row({
  items,
  reverse = false,
}: {
  items: typeof testimonials
  reverse?: boolean
}) {
  return (
    <div className="group flex overflow-hidden">
      <div
        className="flex shrink-0 gap-5 pr-5 animate-marquee group-hover:[animation-play-state:paused]"
        style={reverse ? { animationDirection: 'reverse' } : undefined}
      >
        {items.map((t, i) => (
          <Card key={`a-${i}`} t={t} />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="flex shrink-0 gap-5 pr-5 animate-marquee group-hover:[animation-play-state:paused]"
        style={reverse ? { animationDirection: 'reverse' } : undefined}
      >
        {items.map((t, i) => (
          <Card key={`b-${i}`} t={t} />
        ))}
      </div>
    </div>
  )
}

export function Testimonials() {
  return (
    <section className="relative overflow-hidden py-24">
      <Reveal className="mx-auto mb-14 max-w-2xl px-4 text-center">
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-secondary">
          Voices of Confidence
        </p>
        <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
          Loved by women who move boldly
        </h2>
      </Reveal>

      <div className="relative space-y-5">
        {/* edge fades */}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-background to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-background to-transparent" />

        <Row items={testimonials} />
        <Row items={[...testimonials].reverse()} reverse />
      </div>
    </section>
  )
}
