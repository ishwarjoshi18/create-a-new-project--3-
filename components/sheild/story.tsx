import { Reveal } from './reveal'
import { Particles } from './particles'

export function Story() {
  return (
    <section className="relative overflow-hidden px-4 py-28">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
      >
        <div className="absolute left-1/2 top-1/2 size-[44rem] -translate-x-1/2 -translate-y-1/2 animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.22),transparent_65%)] blur-3xl" />
      </div>
      <Particles count={18} />

      <Reveal className="mx-auto max-w-3xl text-center">
        <h2 className="text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
          Because Safety Should Start{' '}
          <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
            Before Emergencies
          </span>
        </h2>
        <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground">
          Whether it is a college commute, a late-night cab ride, or a solo
          journey, SHEild stays beside you with guidance, support and
          protection.
        </p>
      </Reveal>
    </section>
  )
}
