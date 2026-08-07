// Demo Mode.
//
// "Try Demo" on the login page needs a judge to reach the Dashboard without
// filling in registration, login or OTP. Everything after that must be the
// real SHEild product — real Maps, real routing, real journeys, real
// Guardian Circle — not a parallel demo version of the app.
//
// So a demo session is a REAL account: POST /api/auth/demo creates one on the
// backend (a real row in the users collection, a real JWT) and this just
// saves it through the exact same saveSession() a normal login uses. No page,
// component or other API call needs to know demo mode exists — they all keep
// calling api.getProfile(), api.startJourney(), api.getGuardians() exactly as
// they always have, against the real backend, with a real token.
//
// A previous version of this file answered every API call from fictional
// local data (a fake journey, a fake polyline, a fake distance and ETA). That
// produced a second, parallel "demo version" of the app — which is exactly
// what this feature must not be — so it has been removed entirely.

import { saveSession } from "./auth"
import { api } from "./api"

export async function startDemoSession(): Promise<void> {
  const { token, user } = await api.demoLogin()
  saveSession(token, user)
}
