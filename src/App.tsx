import { Routes, Route } from "react-router-dom"
import Home from "./pages/Home"
import Login from "./pages/Login"
import Signup from "./pages/Signup"
import Verify from "./pages/Verify"
import Dashboard from "./pages/Dashboard"
import Guardian from "./pages/Guardian"
import StartJourney from "./pages/StartJourney"
import LiveTracking from "./pages/LiveTracking"
import SafeArrival from "./pages/SafeArrival"
import Sos from "./pages/Sos"
import Assistant from "./pages/Assistant"
import Profile from "./pages/Profile"
import History from "./pages/History"
import Analytics from "./pages/Analytics"

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/verify" element={<Verify />} />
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
    </Routes>
  )
}
