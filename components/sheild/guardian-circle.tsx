import { Heart, UserPlus, MapPin, MessageCircleHeart } from 'lucide-react'
import { Reveal } from './reveal'

const points = [
  {
    icon: UserPlus,
    title: 'Invite your people',
    text: 'Add the family and friends you trust to your private circle.',
  },
  {
    icon: MapPin,
    title: 'Share gently',
    text: 'Let them follow your live journey only when you choose to.',
  },
  {
    icon: MessageCircleHeart,
    title: 'Stay connected',
    text: 'Soft check-ins keep everyone reassured, never anxious.',
  },
]

export function GuardianCircle() {
  return (
    <section id="guardian-circle" className="relative px-4 py-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
        <Reveal>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-secondary">
            Guardian Circle
          </p>
          <h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
            The people who care, gently by your side
          </h2>
          <p className="mt-4 text-pretty text-muted-foreground">
            Your Guardian Circle is a private group of trusted people. They stay
            quietly informed and ready to support, turning everyday journeys
            into shared peace of mind.
          </p>

          <ul className="mt-8 space-y-4">
            {points.map((point) => (
              <li key={point.title} className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30">
                  <point.icon className="size-5 text-secondary" />
                </span>
                <div>
                  <h3 className="font-semibold">{point.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {point.text}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <a
            href="#contact"
            className="mt-8 inline-flex items-center gap-2 rounded-full glass px-6 py-3 text-sm font-medium transition-colors hover:bg-primary/10"
          >
            <Heart className="size-4 text-accent" />
            Become a Guardian
          </a>
        </Reveal>

        <Reveal delay={120} className="relative">
          <div className="relative mx-auto aspect-square w-full max-w-md">
            <div className="absolute inset-0 rounded-[2.5rem] bg-[radial-gradient(circle,rgba(168,85,247,0.25),transparent_70%)] blur-2xl" />
            <div className="relative grid h-full grid-cols-2 gap-4">
              {[
                { name: 'Aanya', role: 'Sister', tone: 'primary' },
                { name: 'Maya', role: 'Best friend', tone: 'accent' },
                { name: 'Ria', role: 'Mom', tone: 'accent' },
                { name: 'Sara', role: 'Roommate', tone: 'primary' },
              ].map((g, i) => (
                <div
                  key={g.name}
                  className="flex flex-col items-center justify-center rounded-3xl glass p-6 text-center animate-float"
                  style={{ animationDelay: `${i * 0.7}s`, animationDuration: `${8 + i}s` }}
                >
                  <span
                    className={`flex size-14 items-center justify-center rounded-full text-lg font-semibold ${
                      g.tone === 'accent'
                        ? 'bg-accent/20 text-accent ring-1 ring-accent/40'
                        : 'bg-primary/20 text-secondary ring-1 ring-primary/40'
                    }`}
                  >
                    {g.name.charAt(0)}
                  </span>
                  <p className="mt-3 font-semibold">{g.name}</p>
                  <p className="text-xs text-muted-foreground">{g.role}</p>
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-secondary/15 px-2 py-0.5 text-[10px] text-secondary">
                    <span className="size-1.5 rounded-full bg-secondary" />
                    Connected
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
