import { ShieldCheck, AtSign, Send, Globe, Phone, Mail } from 'lucide-react'

const columns = [
  {
    title: 'Product',
    links: ['Features', 'How It Works', 'Guardian Circle', 'SHE Score'],
  },
  {
    title: 'Company',
    links: ['About', 'Contact', 'Careers', 'Press'],
  },
  {
    title: 'Resources',
    links: ['Safety Tips', 'Help Center', 'Community', 'Blog'],
  },
]

const emergencyResources = [
  { label: 'Women Helpline (India)', value: '1091' },
  { label: 'Emergency Services', value: '112' },
]

export function Footer() {
  return (
    <footer className="relative border-t border-border px-4 pb-10 pt-16">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-10 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <a href="#home" className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
                <ShieldCheck className="size-5 text-secondary" />
              </span>
              <span className="text-lg font-semibold tracking-tight">
                SH<span className="text-secondary">E</span>ild
              </span>
            </a>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
              Prevention before protection. Empowering every journey with
              confidence, community and care.
            </p>

            <div className="mt-6 rounded-2xl glass p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Emergency Resources
              </p>
              <ul className="mt-3 space-y-2">
                {emergencyResources.map((r) => (
                  <li
                    key={r.label}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="text-muted-foreground">{r.label}</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      <Phone className="size-3.5 text-accent" />
                      {r.value}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {columns.map((col) => (
            <div key={col.title}>
              <h3 className="text-sm font-semibold">{col.title}</h3>
              <ul className="mt-4 space-y-3">
                {col.links.map((link) => (
                  <li key={link}>
                    <a
                      href="#"
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {link}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-6 border-t border-border pt-8 sm:flex-row">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
            <span>© {new Date().getFullYear()} SHEild</span>
            <a href="#" className="transition-colors hover:text-foreground">
              Privacy Policy
            </a>
            <a href="#" className="transition-colors hover:text-foreground">
              Terms
            </a>
            <a
              href="#contact"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
            >
              <Mail className="size-3.5" />
              hello@sheild.app
            </a>
          </div>

          <div className="flex items-center gap-2">
            {[AtSign, Send, Globe].map((Icon, i) => (
              <a
                key={i}
                href="#"
                aria-label="Social link"
                className="flex size-10 items-center justify-center rounded-xl glass transition-colors hover:bg-primary/10"
              >
                <Icon className="size-4 text-secondary" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  )
}
