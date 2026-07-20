import {
  Gauge,
  MapPinned,
  Users,
  Mic,
  Siren,
  LineChart,
} from 'lucide-react'
import { Reveal } from './reveal'

const features = [
  {
    icon: Gauge,
    title: 'SHE Score',
    text: 'A gentle confidence score that reflects how safe a journey feels, in real time.',
  },
  {
    icon: MapPinned,
    title: 'Live Journey Tracking',
    text: 'Share your live journey softly with the people you trust most.',
  },
  {
    icon: Users,
    title: 'Guardian Circle',
    text: 'Invite trusted guardians who can check in and support you anytime.',
  },
  {
    icon: Mic,
    title: 'Voice Activated Help',
    text: 'A discreet voice cue can summon support without lifting a finger.',
  },
  {
    icon: Siren,
    title: 'SOS Assistance',
    text: 'One calm tap alerts your circle and shares your live location instantly.',
  },
  {
    icon: LineChart,
    title: 'Journey Insights',
    text: 'Personal, private reflections that help you plan calmer routes over time.',
  },
]

export function Features() {
  return (
    <section id="features" className="relative px-4 py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-secondary">
            Features
          </p>
          <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
            Everything you need to feel confident
          </h2>
          <p className="mt-4 text-pretty text-muted-foreground">
            Thoughtfully designed tools that quietly work in the background, so
            you can focus on where you&apos;re going.
          </p>
        </Reveal>

        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature, i) => (
            <Reveal
              key={feature.title}
              delay={(i % 3) * 80}
              className="group relative h-full overflow-hidden rounded-3xl glass p-7 transition-all duration-500 hover:-translate-y-1.5"
            >
              <div className="absolute -right-10 -top-10 size-32 rounded-full bg-primary/10 blur-2xl transition-opacity duration-500 group-hover:opacity-100 opacity-40" />
              <span className="relative flex size-12 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,rgba(168,85,247,0.25),rgba(236,72,153,0.25))] ring-1 ring-primary/30">
                <feature.icon className="size-6 text-secondary" />
              </span>
              <h3 className="relative mt-5 text-lg font-semibold">
                {feature.title}
              </h3>
              <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">
                {feature.text}
              </p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
