// Voice guidance.
//
// Uses the browser's own SpeechSynthesis, so nothing is sent anywhere and no
// key is required. Guidance is opt-in and the preference is remembered.

const MUTE_KEY = "sheild.voice.muted"

// Repeating the same instruction every second would be unbearable, so an
// identical phrase is suppressed unless this much time has passed.
const REPEAT_WINDOW_MS = 12000

let lastPhrase = ""
let lastSpokenAt = 0

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window
}

export function isMuted(): boolean {
  if (typeof window === "undefined") return true
  // Default is muted: audio that starts without being asked for is hostile,
  // and browsers block it before a user gesture anyway.
  return localStorage.getItem(MUTE_KEY) !== "false"
}

export function setMuted(muted: boolean) {
  if (typeof window === "undefined") return
  localStorage.setItem(MUTE_KEY, muted ? "true" : "false")
  if (muted) cancelSpeech()
}

export function cancelSpeech() {
  if (!isSpeechSupported()) return
  window.speechSynthesis.cancel()
}

export type SpeakOptions = {
  // Say it even if the same phrase was just spoken (e.g. a re-route alert).
  force?: boolean
  // Cancel anything mid-sentence first, for urgent announcements.
  interrupt?: boolean
}

export function speak(text: string, { force, interrupt }: SpeakOptions = {}) {
  if (!text || !isSpeechSupported() || isMuted()) return

  const now = Date.now()
  if (!force && text === lastPhrase && now - lastSpokenAt < REPEAT_WINDOW_MS) {
    return
  }

  lastPhrase = text
  lastSpokenAt = now

  if (interrupt) window.speechSynthesis.cancel()

  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = 1.02
  utterance.pitch = 1
  utterance.volume = 1
  utterance.lang = "en-IN"

  // Prefer an English voice when the platform offers a choice.
  const voices = window.speechSynthesis.getVoices()
  const preferred =
    voices.find((v) => v.lang === "en-IN") ??
    voices.find((v) => v.lang.startsWith("en"))
  if (preferred) utterance.voice = preferred

  window.speechSynthesis.speak(utterance)
}

// Clears the dedupe memory, so the next instruction is always spoken. Used
// when guidance is switched on, or after a route change.
export function resetSpeechMemory() {
  lastPhrase = ""
  lastSpokenAt = 0
}
