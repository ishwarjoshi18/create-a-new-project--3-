import { ArrowRight, Sparkles } from 'lucide-react'
import { Ecosystem } from './ecosystem'
import { Particles } from './particles'

const journeySteps = ['Journey', 'Prevention', 'Support', 'Protection']

export function Hero() {
  return (
    <section
      id="home"
      className="relative isolate overflow-hidden px-4 pb-20 pt-32 sm:pt-40"
    >
      {/* Aurora gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -left-32 -top-24 size-[40rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(168,85,247,0.45),transparent_60%)] blur-3xl" />
        <div
          className="absolute -right-40 top-10 size-[36rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.35),transparent_60%)] blur-3xl"
          style={{ animationDelay: '4s' }}
        />
        <div
          className="absolute bottom-0 left-1/3 size-[34rem] animate-aurora rounded-full bg-[radial-gradient(circle,rgba(192,132,252,0.3),transparent_60%)] blur-3xl"
          style={{ animationDelay: '8s' }}
        />
      </div>
      <Particles count={24} />

      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
        <div className="text-center lg:text-left">
          <span className="inline-flex items-center gap-2 rounded-full glass px-4 py-1.5 text-xs font-medium text-secondary">
            <Sparkles className="size-3.5" />
            Prevention Before Protection
          </span>

          <h1 className="mt-6 text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Every Journey Deserves{' '}
            <span className="bg-[linear-gradient(120deg,#C084FC,#EC4899)] bg-clip-text text-transparent">
              Confidence
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg lg:mx-0">
            SHEild empowers women through prevention, trusted guardians, smart
            journey guidance and instant emergency support.
          </p>

          <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row lg:justify-start">
            <a
              href="#how-it-works"
              className="group inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-[0_0_30px_-6px_rgba(168,85,247,0.9)] transition-transform duration-300 hover:scale-105"
            >
              Start Safe Journey
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
            </a>
            <a
              href="#features"
              className="inline-flex items-center gap-2 rounded-full glass px-6 py-3 text-sm font-medium text-foreground transition-colors hover:bg-primary/10"
            >
              Explore Features
            </a>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-2 gap-y-3 lg:justify-start">
            {journeySteps.map((step, i) => (
              <div key={step} className="flex items-center gap-2">
                <span className="rounded-full glass px-3 py-1 text-xs font-medium text-muted-foreground">
                  {step}
                </span>
                {i < journeySteps.length - 1 && (
                  <ArrowRight className="size-3 text-primary/60" />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="relative">
          <Ecosystem />
        </div>
      </div>
    </section>
  )
}
