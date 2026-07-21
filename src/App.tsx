import { Suspense, lazy } from "react"
import { Routes, Route } from "react-router-dom"

import { PageLoader } from "@/components/sheild/states"
import { AiAssistant } from "@/components/sheild/ai-assistant"

// The landing page and auth screens are the first paint for a new visitor, so
// they stay in the main chunk. Everything behind the login is code-split —
// the map libraries in particular should not be downloaded by someone who is
// only visiting the marketing page.
import Home from "./pages/Home"
import Login from "./pages/Login"
import Signup from "./pages/Signup"

const Dashboard = lazy(() => import("./pages/Dashboard"))
const Guardian = lazy(() => import("./pages/Guardian"))
const StartJourney = lazy(() => import("./pages/StartJourney"))
const LiveTracking = lazy(() => import("./pages/LiveTracking"))
const SafeArrival = lazy(() => import("./pages/SafeArrival"))
const Sos = lazy(() => import("./pages/Sos"))
const Assistant = lazy(() => import("./pages/Assistant"))
const Profile = lazy(() => import("./pages/Profile"))
const History = lazy(() => import("./pages/History"))
const Analytics = lazy(() => import("./pages/Analytics"))
const Settings = lazy(() => import("./pages/Settings"))
const GuardianLogin = lazy(() => import("./pages/GuardianLogin"))
const GuardianSignup = lazy(() => import("./pages/GuardianSignup"))
const GuardianPortal = lazy(() => import("./pages/GuardianPortal"))
const NotFound = lazy(() => import("./pages/NotFound"))

export default function App() {
  return (
    <>
      {/* First tab stop on every page. Without it, a keyboard user crosses the
          entire sidebar before reaching the content, on every navigation. */}
      <a href="#main" className="skip-link">
        Skip to main content
      </a>

      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/guardian" element={<Guardian />} />
          <Route path="/start-journey" element={<StartJourney />} />
          <Route path="/live-tracking" element={<LiveTracking />} />
          <Route path="/safe-arrival" element={<SafeArrival />} />
          <Route path="/sos" element={<Sos />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/history" element={<History />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/settings" element={<Settings />} />

          {/* Guardian portal: a separate account type with its own session. */}
          <Route path="/guardian/login" element={<GuardianLogin />} />
          <Route path="/guardian/signup" element={<GuardianSignup />} />
          <Route path="/guardian/portal" element={<GuardianPortal />} />

          {/* Previously an unknown URL rendered a blank page. */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>

      {/* Available on every authenticated screen; hides itself elsewhere. */}
      <AiAssistant />
    </>
  )
}
