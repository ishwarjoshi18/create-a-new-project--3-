import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LayoutDashboard, LogIn, Menu, ShieldCheck, UserPlus, X } from 'lucide-react'
import { isAuthenticated } from '@/lib/auth'
import { cn } from '@/lib/utils'

const links = [
  { label: 'Home', href: '#home' },
  { label: 'Features', href: '#features' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Guardian Circle', href: '#guardian-circle' },
  { label: 'Contact', href: '#contact' },
]

export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  // Read once on mount: a signed-in visitor should not be asked to sign up.
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => setSignedIn(isAuthenticated()), [])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header className="fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-4">
      <nav
        className={cn(
          'flex w-full max-w-6xl items-center justify-between rounded-2xl px-4 py-3 transition-all duration-500 sm:px-6',
          scrolled
            ? 'glass shadow-[0_8px_40px_-12px_rgba(168,85,247,0.45)]'
            : 'border border-transparent',
        )}
      >
        <a href="#home" className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
            <ShieldCheck className="size-5 text-secondary" />
          </span>
          <span className="text-lg font-semibold tracking-tight">
            SH<span className="text-secondary">E</span>ild
          </span>
        </a>

        <ul className="hidden items-center gap-1 lg:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          {signedIn ? (
            <Link
              to="/dashboard"
              className="hidden items-center gap-2 rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-105 sm:inline-flex"
            >
              <LayoutDashboard className="size-4" />
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="hidden items-center gap-2 rounded-full border border-primary/40 bg-transparent px-5 py-2.5 text-sm font-medium text-foreground transition-all duration-300 hover:border-primary/70 hover:bg-primary/10 hover:shadow-[0_0_24px_-4px_rgba(168,85,247,0.7)] sm:inline-flex"
              >
                <LogIn className="size-4" />
                Login
              </Link>
              <Link
                to="/signup"
                className="hidden items-center gap-2 rounded-full bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-105 hover:shadow-[0_0_32px_-4px_rgba(236,72,153,0.9)] sm:inline-flex"
              >
                <UserPlus className="size-4" />
                Sign Up
              </Link>
            </>
          )}
          <button
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((v) => !v)}
            className="flex size-10 items-center justify-center rounded-xl glass lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </nav>

      {open && (
        <>
          {/* Dark overlay behind the menu */}
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[9998] bg-black/55 backdrop-blur-sm lg:hidden"
          />

          {/* Solid menu drawer */}
          <div
            className="animate-pop-in fixed inset-x-4 top-20 z-[9999] overflow-hidden rounded-2xl border p-4 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.6)] lg:hidden"
            style={{
              background: 'rgba(20, 16, 45, 0.95)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              borderColor: 'rgba(255, 255, 255, 0.12)',
            }}
          >
            <ul className="flex flex-col gap-2">
              {links.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    onClick={() => setOpen(false)}
                    className="block rounded-xl px-4 py-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
              {signedIn ? (
                <li className="mt-2 border-t border-white/10 pt-3">
                  <Link
                    to="/dashboard"
                    onClick={() => setOpen(false)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-4 py-3 text-center text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)]"
                  >
                    <LayoutDashboard className="size-4" />
                    Go to Dashboard
                  </Link>
                </li>
              ) : (
                <>
                  <li className="mt-2 border-t border-white/10 pt-3">
                    <Link
                      to="/login"
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-center gap-2 rounded-xl border border-primary/40 bg-transparent px-4 py-3 text-center text-sm font-medium text-foreground transition-colors hover:bg-primary/10"
                    >
                      <LogIn className="size-4" />
                      Login
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/signup"
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-4 py-3 text-center text-sm font-medium text-primary-foreground shadow-[0_0_24px_-4px_rgba(168,85,247,0.8)]"
                    >
                      <UserPlus className="size-4" />
                      Sign Up
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </div>
        </>
      )}
    </header>
  )
}
