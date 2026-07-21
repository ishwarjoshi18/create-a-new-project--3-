// Voice command recognition.
//
// Uses the browser's own SpeechRecognition — nothing is sent to a server and
// no key is required — and is the counterpart to lib/speech.ts, which speaks.
// Support is limited to Chromium-based browsers, so every consumer must handle
// `supported: false` by offering the same commands as buttons.
//
// Commands that belong to a specific screen (repeat/mute navigation, end
// journey) are broadcast as window events rather than routed here, because the
// state they act on lives in the page that owns the journey.

import { useCallback, useEffect, useRef, useState } from "react"

export type VoiceCommandId =
  | "start-journey"
  | "end-journey"
  | "send-sos"
  | "call-guardian"
  | "repeat-navigation"
  | "mute-navigation"

export type VoiceCommand = {
  id: VoiceCommandId
  phrase: string
  hint: string
  // Lowercase fragments; a transcript containing any of them matches.
  match: string[]
}

export const VOICE_COMMANDS: VoiceCommand[] = [
  {
    id: "start-journey",
    phrase: "Start journey",
    hint: "Opens the journey planner",
    match: ["start journey", "start a journey", "begin journey", "new journey"],
  },
  {
    id: "end-journey",
    phrase: "End journey",
    hint: "Confirms your safe arrival",
    match: ["end journey", "end the journey", "i have arrived", "i've arrived", "arrived safely", "finish journey"],
  },
  {
    id: "send-sos",
    phrase: "Send SOS",
    hint: "Raises an emergency alert",
    match: ["send sos", "sos", "emergency", "help me", "send help"],
  },
  {
    id: "call-guardian",
    phrase: "Call guardian",
    hint: "Opens your guardian circle",
    match: ["call guardian", "call my guardian", "contact guardian", "guardian circle"],
  },
  {
    id: "repeat-navigation",
    phrase: "Repeat navigation",
    hint: "Says the current instruction again",
    match: ["repeat navigation", "repeat", "say again", "repeat directions", "what's the direction"],
  },
  {
    id: "mute-navigation",
    phrase: "Mute navigation",
    hint: "Silences voice guidance",
    match: ["mute navigation", "mute", "be quiet", "stop talking", "silence"],
  },
]

// Longest fragment first, so "start a journey" is not shadowed by "journey".
const ORDERED = VOICE_COMMANDS.flatMap((command) =>
  command.match.map((fragment) => ({ command, fragment })),
).sort((a, b) => b.fragment.length - a.fragment.length)

export function matchCommand(transcript: string): VoiceCommand | null {
  const text = transcript.toLowerCase().trim()
  if (!text) return null
  return ORDERED.find(({ fragment }) => text.includes(fragment))?.command ?? null
}

// ==========================================
// Page-scoped commands
// ==========================================
//
// Dispatched on window so the page that actually owns the live journey can
// respond, without this module needing a reference to it.

export const VOICE_EVENT = "sheild:voice-command"

export function dispatchVoiceCommand(id: VoiceCommandId) {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(VOICE_EVENT, { detail: { id } }))
}

/** Subscribes to voice commands handled by the current screen. */
export function useVoiceCommand(
  handler: (id: VoiceCommandId) => void,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return

    function onCommand(event: Event) {
      const id = (event as CustomEvent<{ id: VoiceCommandId }>).detail?.id
      if (id) handlerRef.current(id)
    }

    window.addEventListener(VOICE_EVENT, onCommand)
    return () => window.removeEventListener(VOICE_EVENT, onCommand)
  }, [enabled])
}

// ==========================================
// Recognition
// ==========================================

/* eslint-disable @typescript-eslint/no-explicit-any */

export type VoiceRecognition = {
  supported: boolean
  listening: boolean
  transcript: string
  error: string | null
  start: () => void
  stop: () => void
  toggle: () => void
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false
  return !!(
    (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  )
}

export function useVoiceRecognition({
  onCommand,
  onUnrecognised,
  continuous = true,
}: {
  onCommand: (command: VoiceCommand, transcript: string) => void
  onUnrecognised?: (transcript: string) => void
  continuous?: boolean
}): VoiceRecognition {
  const [supported] = useState(isSpeechRecognitionSupported)
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState("")
  const [error, setError] = useState<string | null>(null)

  const recognitionRef = useRef<any>(null)
  // Distinguishes "the browser ended the session" from "the user pressed stop",
  // so continuous mode can restart itself without fighting a deliberate stop.
  const wantsListeningRef = useRef(false)

  const onCommandRef = useRef(onCommand)
  onCommandRef.current = onCommand
  const onUnrecognisedRef = useRef(onUnrecognised)
  onUnrecognisedRef.current = onUnrecognised

  useEffect(() => {
    if (!supported) return

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition

    const recognition = new SpeechRecognitionCtor()
    recognition.continuous = continuous
    recognition.interimResults = false
    recognition.lang = "en-IN"
    recognition.maxAlternatives = 3

    recognition.onresult = (event: any) => {
      // Every alternative is checked, because "SOS" is frequently transcribed
      // as "so is" or "sos" depending on the accent model.
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        for (let a = 0; a < result.length; a++) {
          const text = String(result[a]?.transcript ?? "").trim()
          if (!text) continue

          const command = matchCommand(text)
          if (command) {
            setTranscript(text)
            setError(null)
            onCommandRef.current(command, text)
            return
          }
        }

        const spoken = String(result[0]?.transcript ?? "").trim()
        if (spoken) {
          setTranscript(spoken)
          onUnrecognisedRef.current?.(spoken)
        }
      }
    }

    recognition.onerror = (event: any) => {
      const code = event?.error
      if (code === "no-speech" || code === "aborted") return

      wantsListeningRef.current = false
      setListening(false)
      setError(
        code === "not-allowed" || code === "service-not-allowed"
          ? "Microphone permission denied."
          : "Voice input stopped. Tap the mic to try again.",
      )
    }

    recognition.onend = () => {
      // Chrome ends the session every few seconds even in continuous mode;
      // restarting keeps hands-free listening actually hands-free.
      if (wantsListeningRef.current) {
        try {
          recognition.start()
          return
        } catch {
          /* already starting; fall through to stopped */
        }
      }
      setListening(false)
    }

    recognitionRef.current = recognition

    return () => {
      wantsListeningRef.current = false
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.stop()
      } catch {
        /* never started */
      }
      recognitionRef.current = null
    }
  }, [supported, continuous])

  const start = useCallback(() => {
    const recognition = recognitionRef.current
    if (!recognition) return
    setError(null)
    setTranscript("")
    wantsListeningRef.current = true
    try {
      recognition.start()
      setListening(true)
    } catch {
      // start() throws if a session is already running, which is harmless.
      setListening(true)
    }
  }, [])

  const stop = useCallback(() => {
    const recognition = recognitionRef.current
    wantsListeningRef.current = false
    setListening(false)
    try {
      recognition?.stop()
    } catch {
      /* never started */
    }
  }, [])

  const toggle = useCallback(() => {
    if (wantsListeningRef.current) stop()
    else start()
  }, [start, stop])

  return { supported, listening, transcript, error, start, stop, toggle }
}

/* eslint-enable @typescript-eslint/no-explicit-any */
