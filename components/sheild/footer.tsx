import { Link } from 'react-router-dom'
import {
  ShieldCheck,
  AtSign,
  Send,
  Globe,
  Mail,
  Siren,
  Ambulance,
  Flame,
  HeartHandshake,
  Building2,
  PhoneCall,
} from 'lucide-react'

// India's national emergency numbers. Rendered as tel: links so a tap dials
// straight away — on a safety product these are the most important controls
// on the page, so they are sized accordingly.
const emergencyNumbers = [
  {
    label: 'National Emergency',
    number: '112',
    icon: Siren,
    color: '#F43F5E',
    note: 'All services',
  },
  {
    label: 'Police',
    number: '100',
    icon: Building2,
    color: '#60A5FA',
    note: 'Or dial 112',
  },
  {
    label: 'Women Helpline',
    number: '1091',
    icon: HeartHandshake,
    color: '#C084FC',
    note: '24x7 support',
  },
  {
    label: 'Ambulance',
    number: '108',
    icon: Ambulance,
    color: '#34D399',
    note: 'Medical help',
  },
  {
    label: 'Fire',
    number: '101',
    icon: Flame,
    color: '#FBBF24',
    note: 'Fire services',
  },
]

const columns: {
  title: string
  links: { label: string; href: string; internal?: boolean }[]
}[] = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '#features' },
      { label: 'How It Works', href: '#how-it-works' },
      { label: 'Guardian Circle', href: '#guardian-circle' },
      { label: 'Create account', href: '/signup', internal: true },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About', href: '#story' },
      { label: 'Contact', href: 'mailto:hello@sheild.app' },
      { label: 'Guardian sign in', href: '/guardian/login', internal: true },
      { label: 'Log in', href: '/login', internal: true },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy Policy', href: '#privacy' },
      { label: 'Terms of Service', href: '#terms' },
      { label: 'Safety Tips', href: '#why-sheild' },
    ],
  },
]

export function Footer() {
  return (
    <footer className="relative border-t border-border px-4 pb-10 pt-16">
      <div className="mx-auto max-w-6xl">
        {/* Emergency numbers */}
        <section
          aria-label="Emergency numbers"
          className="rounded-3xl border border-rose-500/25 bg-[linear-gradient(135deg,rgba(244,63,94,0.10),rgba(236,72,153,0.05))] p-5 sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.14em] text-rose-200">
              <PhoneCall className="size-4" />
              Emergency numbers
            </h2>
            <p className="text-xs text-muted-foreground">
              Tap any number to call immediately
            </p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {emergencyNumbers.map(({ label, number, icon: Icon, color, note }) => (
              <a
                key={label}
                href={`tel:${number}`}
                aria-label={`Call ${label} on ${number}`}
                className="group flex flex-col items-center gap-2 rounded-2xl border border-border bg-white/[0.03] p-4 text-center transition-all duration-300 hover:-translate-y-1 hover:border-rose-500/40 hover:bg-rose-500/[0.07]"
              >
                <span
                  className="flex size-11 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:scale-110"
                  style={{ background: `${color}1f`, color }}
                >
                  <Icon className="size-5" />
                </span>
                <span className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  {number}
                </span>
                <span className="text-xs font-medium text-foreground">{label}</span>
                <span className="text-[0.65rem] text-muted-foreground">{note}</span>
              </a>
            ))}
          </div>
        </section>

        {/* Brand + links */}
        <div className="mt-12 grid gap-10 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <Link to="/" className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] shadow-[0_0_24px_-8px_rgba(168,85,247,0.9)]">
                <ShieldCheck className="size-5 text-white" />
              </span>
              <span className="text-lg font-semibold tracking-tight">
                SH<span className="text-secondary">E</span>ild
              </span>
            </Link>

            <p className="mt-4 max-w-sm text-pretty text-sm leading-relaxed text-muted-foreground">
              Safety that thinks ahead. SHEild analyses your route before you
              travel, watches over every journey, and brings your guardian circle
              to you the moment something feels wrong.
            </p>

            <a
              href="mailto:hello@sheild.app"
              className="mt-5 inline-flex items-center gap-2 rounded-full border border-border bg-white/[0.03] px-4 py-2 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <Mail className="size-4 text-secondary" />
              hello@sheild.app
            </a>

            <div className="mt-5 flex items-center gap-2">
              {[
                { Icon: AtSign, label: 'SHEild on X' },
                { Icon: Send, label: 'SHEild on Telegram' },
                { Icon: Globe, label: 'SHEild website' },
              ].map(({ Icon, label }) => (
                <a
                  key={label}
                  href="#contact"
                  aria-label={label}
                  className="flex size-9 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:border-primary/50 hover:text-secondary"
                >
                  <Icon className="size-4" />
                </a>
              ))}
            </div>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <h3 className="text-sm font-semibold tracking-tight text-foreground">
                {column.title}
              </h3>
              <ul className="mt-4 space-y-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.internal ? (
                      <Link
                        to={link.href}
                        className="text-sm text-muted-foreground transition-colors hover:text-secondary"
                      >
                        {link.label}
                      </Link>
                    ) : (
                      <a
                        href={link.href}
                        className="text-sm text-muted-foreground transition-colors hover:text-secondary"
                      >
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom bar */}
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border pt-6 sm:flex-row">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} SHEild. Built for safety, not for show.
          </p>
          <div className="flex items-center gap-5">
            <a
              href="#privacy"
              className="text-xs text-muted-foreground transition-colors hover:text-secondary"
            >
              Privacy
            </a>
            <a
              href="#terms"
              className="text-xs text-muted-foreground transition-colors hover:text-secondary"
            >
              Terms
            </a>
            <a
              href="#story"
              className="text-xs text-muted-foreground transition-colors hover:text-secondary"
            >
              About
            </a>
            <a
              href="mailto:hello@sheild.app"
              className="text-xs text-muted-foreground transition-colors hover:text-secondary"
            >
              Contact
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}
