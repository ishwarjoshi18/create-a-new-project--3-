import { Navbar } from '@/components/sheild/navbar'
import { Hero } from '@/components/sheild/hero'
import { WhySheild } from '@/components/sheild/why-sheild'
import { HowItWorks } from '@/components/sheild/how-it-works'
import { Features } from '@/components/sheild/features'
import { GuardianCircle } from '@/components/sheild/guardian-circle'
import { Story } from '@/components/sheild/story'
import { Testimonials } from '@/components/sheild/testimonials'
import { FinalCta } from '@/components/sheild/final-cta'
import { Footer } from '@/components/sheild/footer'

export default function Page() {
  return (
    <main id="main" tabIndex={-1} className="relative min-h-screen overflow-x-hidden bg-background">
      <Navbar />
      <Hero />
      <WhySheild />
      <HowItWorks />
      <Features />
      <GuardianCircle />
      <Story />
      <Testimonials />
      <FinalCta />
      <Footer />
    </main>
  )
}
