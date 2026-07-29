// Emergency SOS alarm: continuous vibration + siren.
//
// Runs until the user confirms they are safe or cancels the SOS — never on a
// timer of its own. That is the whole point: an alarm that stops by itself
// after ten seconds is a notification, not an emergency signal.
//
// This is a web app (Vite + React), so both halves use browser APIs:
//
//   Vibration — navigator.vibrate(). Supported on Android Chrome/Firefox.
//               iOS Safari does not implement it at all and there is no
//               polyfill; on iOS the siren carries the alarm alone.
//
//   Siren     — Web Audio, synthesised rather than a bundled .mp3. A real
//               two-tone siren is an oscillator sweeping between two
//               frequencies, which costs nothing to ship and cannot fail to
//               load or be blocked as a media file.
//
// If this app is later ported to React Native, only this module changes:
// `Vibration.vibrate([...], true)` from react-native and expo-av (or
// react-native-sound) for the siren, behind the same start/stop/isRunning
// contract. Nothing that calls it would need to change.

// ==========================================
// Vibration
// ==========================================
//
// A vibration pattern does not loop — the spec runs it once. Continuous
// vibration is therefore a pattern re-armed on an interval slightly shorter
// than its own length, so there is no audible gap between repeats.

const VIBRATION_PATTERN = [600, 200, 600, 200, 600, 400]

const PATTERN_MS = VIBRATION_PATTERN.reduce((total, ms) => total + ms, 0)

// Re-armed a little early so the pattern never lapses between cycles.
const REARM_MS = PATTERN_MS - 120

export function canVibrate(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function"
}

// ==========================================
// Siren
// ==========================================

const SIREN_LOW_HZ = 620
const SIREN_HIGH_HZ = 1180

// One full low->high->low sweep. Fast enough to read as an alarm rather than
// a slow whine.
const SWEEP_SECONDS = 0.7

// Loud enough to be heard in a bag, short of the clipping that makes a phone
// speaker buzz instead of ring.
const SIREN_GAIN = 0.32

type AlarmState = {
  audio: AudioContext | null
  oscillator: OscillatorNode | null
  gain: GainNode | null
  vibrationTimer: ReturnType<typeof setInterval> | null
  sweepTimer: ReturnType<typeof setInterval> | null
  running: boolean
}

const state: AlarmState = {
  audio: null,
  oscillator: null,
  gain: null,
  vibrationTimer: null,
  sweepTimer: null,
  running: false,
}

const listeners = new Set<(running: boolean) => void>()

function emit() {
  for (const listener of listeners) listener(state.running)
}

// ==========================================
// Siren control
// ==========================================

function startSiren() {
  // Safari still only exposes the prefixed constructor.
  const Ctor =
    typeof window !== "undefined"
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      : undefined

  if (!Ctor) return

  try {
    const audio = new Ctor()

    // Autoplay policy suspends a context created outside a user gesture. The
    // SOS button press is a gesture, so this resolves; if it does not, the
    // vibration still runs.
    if (audio.state === "suspended") void audio.resume()

    const oscillator = audio.createOscillator()
    const gain = audio.createGain()

    // A sawtooth carries far better through a pocket than a sine, which reads
    // as a soft hum.
    oscillator.type = "sawtooth"
    oscillator.frequency.setValueAtTime(SIREN_LOW_HZ, audio.currentTime)

    // Ramped rather than set: a gain that jumps from 0 to full produces an
    // audible click on every start.
    gain.gain.setValueAtTime(0, audio.currentTime)
    gain.gain.linearRampToValueAtTime(SIREN_GAIN, audio.currentTime + 0.08)

    oscillator.connect(gain)
    gain.connect(audio.destination)
    oscillator.start()

    state.audio = audio
    state.oscillator = oscillator
    state.gain = gain

    // The sweep is scheduled one cycle ahead on the audio clock, which is
    // sample-accurate — driving it from setInterval alone would audibly drift.
    const scheduleSweep = () => {
      if (!state.oscillator || !state.audio) return

      const now = state.audio.currentTime
      const frequency = state.oscillator.frequency

      frequency.cancelScheduledValues(now)
      frequency.setValueAtTime(SIREN_LOW_HZ, now)
      frequency.linearRampToValueAtTime(SIREN_HIGH_HZ, now + SWEEP_SECONDS / 2)
      frequency.linearRampToValueAtTime(SIREN_LOW_HZ, now + SWEEP_SECONDS)
    }

    scheduleSweep()
    state.sweepTimer = setInterval(scheduleSweep, SWEEP_SECONDS * 1000)
  } catch {
    // No audio device, or the context was blocked. The vibration and the
    // on-screen alert still convey the SOS.
  }
}

function stopSiren() {
  if (state.sweepTimer) {
    clearInterval(state.sweepTimer)
    state.sweepTimer = null
  }

  try {
    // Faded out for the same reason it was faded in — an abrupt stop clicks.
    if (state.gain && state.audio) {
      const now = state.audio.currentTime
      state.gain.gain.cancelScheduledValues(now)
      state.gain.gain.setValueAtTime(state.gain.gain.value, now)
      state.gain.gain.linearRampToValueAtTime(0, now + 0.12)
    }

    state.oscillator?.stop((state.audio?.currentTime ?? 0) + 0.15)
  } catch {
    /* already stopped */
  }

  const audio = state.audio

  state.oscillator = null
  state.gain = null
  state.audio = null

  // Closed after the fade so the ramp is actually heard. A context left open
  // holds the audio hardware awake and drains battery.
  if (audio) {
    setTimeout(() => {
      void audio.close().catch(() => {})
    }, 200)
  }
}

// ==========================================
// Vibration control
// ==========================================

function startVibration() {
  if (!canVibrate()) return

  const pulse = () => {
    try {
      navigator.vibrate(VIBRATION_PATTERN)
    } catch {
      /* the device refused; nothing to recover */
    }
  }

  pulse()
  state.vibrationTimer = setInterval(pulse, REARM_MS)
}

function stopVibration() {
  if (state.vibrationTimer) {
    clearInterval(state.vibrationTimer)
    state.vibrationTimer = null
  }

  if (!canVibrate()) return

  try {
    // 0 cancels any pattern still running.
    navigator.vibrate(0)
  } catch {
    /* nothing to cancel */
  }
}

// ==========================================
// Public API
// ==========================================

/**
 * Starts the alarm. Idempotent — calling it while already running is a no-op,
 * so a re-render or a second SOS event cannot stack two sirens.
 *
 * Must be called from a user gesture (the SOS button) for the audio to be
 * allowed to play.
 */
export function startSosAlarm() {
  if (state.running) return

  state.running = true

  startVibration()
  startSiren()

  emit()
}

/** Stops the alarm. Safe to call when it is not running. */
export function stopSosAlarm() {
  if (!state.running) {
    // Still clears any stray pattern from a previous page.
    stopVibration()
    return
  }

  state.running = false

  stopVibration()
  stopSiren()

  emit()
}

export function isSosAlarmRunning(): boolean {
  return state.running
}

/**
 * A single short buzz, for the SOS countdown.
 *
 * Separate from the alarm on purpose. The countdown needs one tick per second
 * so the phone can be felt counting down inside a bag or a pocket — the whole
 * reason a countdown exists is to make an accidental press cancellable, and a
 * silent one cannot be cancelled by someone who is not looking at the screen.
 *
 * A no-op where the Vibration API is unavailable (iOS Safari implements none
 * of it), and it deliberately never runs while the alarm itself is going, so a
 * stray tick cannot break the alarm's continuous pattern.
 */
export function pulse(durationMs = 60) {
  if (state.running || !canVibrate()) return
  try {
    navigator.vibrate(durationMs)
  } catch {
    /* some browsers throw when the page is not visible; a missed tick is fine */
  }
}

/** Subscribe to start/stop. Returns an unsubscribe function. */
export function subscribeSosAlarm(listener: (running: boolean) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// A navigation away or a tab close must not leave the phone buzzing.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => stopSosAlarm())
}
