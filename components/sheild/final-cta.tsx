import { ArrowRight, Heart } from 'lucide-react'
import { Reveal } from './reveal'
import { Particles } from './particles'

export function FinalCta() {
  return (
    <section id="contact" className="relative px-4 py-24">
      <Reveal className="relative mx-auto max-w-5xl overflow-hidden rounded-[2.5rem] glass px-6 py-16 text-center sm:px-12 sm:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10"
        >
          <div className="absolute -left-20 top-0 size-80 animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.4),transparent_60%)] blur-3xl" />
          <div
            className="absolute -right-20 bottom-0 size-80 animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.35),transparent_60%)] blur-3xl"
            style={{ animationDelay: '5s' }}
          />
        </div>
        <Particles count={14} />

        <h2 className="text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
          Stay Protected Before{' '}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            Emergencies Happen
          </span>
        </h2>
        <p className="mx-auto mt-5 max-w-xl text-pretty text-muted-foreground">
          Join a community building confidence through prevention. Your journey,
          your circle, your peace of mind.
        </p>

        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href="/signup"
            className="group inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-105"
          >
            Launch SHEild
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </a>
          <a
            href="#guardian-circle"
            className="inline-flex items-center gap-2 rounded-full border border-secondary/40 bg-secondary/5 px-7 py-3.5 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
          >
            <Heart className="size-4 text-accent" />
            Become a Guardian
          </a>
        </div>
      </Reveal>
    </section>
  )
}
