import { MapPin, Bot, Route, Radio, CheckCircle2 } from 'lucide-react'
import { Reveal } from './reveal'

const steps = [
  {
    icon: MapPin,
    title: 'Start Journey',
    text: 'Set your destination and let SHEild know you are on your way.',
  },
  {
    icon: Bot,
    title: 'Safety Analysis',
    text: 'SHEild gently reviews timing, area insights and your preferences.',
  },
  {
    icon: Route,
    title: 'Safe Route Guidance',
    text: 'Receive calm, confidence-building route suggestions.',
  },
  {
    icon: Radio,
    title: 'Live Journey Monitoring',
    text: 'Your Guardian Circle can softly follow along until you arrive.',
  },
  {
    icon: CheckCircle2,
    title: 'Safe Arrival',
    text: 'A reassuring check-in confirms you have reached safely.',
  },
]

export function HowItWorks() {
  return (
    <section id="how-it-works" className="relative px-4 py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-secondary">
            How It Works
          </p>
          <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
            Five gentle steps to a confident journey
          </h2>
        </Reveal>

        <div className="relative mt-16">
          {/* connecting line */}
          <div className="absolute left-1/2 top-0 hidden h-full w-px -translate-x-1/2 bg-gradient-to-b from-primary/40 via-secondary/30 to-accent/40 lg:block" />

          <ol className="space-y-6 lg:space-y-10">
            {steps.map((step, i) => {
              const leftSide = i % 2 === 0
              return (
                <Reveal
                  as="li"
                  key={step.title}
                  delay={i * 80}
                  className="relative lg:grid lg:grid-cols-2 lg:gap-12"
                >
                  {/* center node */}
                  <span className="absolute left-1/2 top-8 z-10 hidden size-5 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_18px_-2px_rgba(168,85,247,0.9)] ring-4 ring-background lg:block" />

                  <div
                    className={
                      leftSide
                        ? 'lg:col-start-1 lg:pr-12 lg:text-right'
                        : 'lg:col-start-2 lg:pl-12'
                    }
                  >
                    <div className="relative rounded-3xl glass p-6 transition-all duration-500 hover:ring-1 hover:ring-secondary/40">
                      <span
                        className={`flex size-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30 ${
                          leftSide ? 'lg:ml-auto' : ''
                        }`}
                      >
                        <step.icon className="size-6 text-secondary" />
                      </span>
                      <h3 className="mt-4 text-lg font-semibold">
                        <span className="text-secondary">
                          {String(i + 1).padStart(2, '0')}
                        </span>{' '}
                        {step.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {step.text}
                      </p>
                    </div>
                  </div>
                </Reveal>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}
