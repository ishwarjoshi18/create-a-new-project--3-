// Hands-free control.
//
// A floating mic that listens for the six journey commands and routes them.
// Navigation-scoped commands (repeat, mute, end journey) are re-broadcast so
// the live tracking screen — which owns the journey state — can act on them;
// everything else is a route change handled here.
//
// Voice is never the only way to do anything: the same commands are listed as
// buttons, which is also the entire interface on browsers without
// SpeechRecognition.

import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Mic, MicOff, X, Radio } from "lucide-react"

import {
  VOICE_COMMANDS,
  dispatchVoiceCommand,
  useVoiceRecognition,
  type VoiceCommand,
  type VoiceCommandId,
} from "@/lib/voice-commands"
import { notify } from "@/lib/notifications"
import { cn } from "@/lib/utils"

// Commands the current screen handles itself.
const PAGE_SCOPED: VoiceCommandId[] = [
  "end-journey",
  "repeat-navigation",
  "mute-navigation",
]

const ROUTES: Partial<Record<VoiceCommandId, string>> = {
  "start-journey": "/start-journey",
  "send-sos": "/sos",
  "call-guardian": "/guardian",
}

export function VoiceCommandBar({ className }: { className?: string }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const { supported, listening, transcript, error, toggle, stop } =
    useVoiceRecognition({
      onCommand: (command) => run(command),
      onUnrecognised: (heard) =>
        setFeedback(`Didn't catch a command in "${heard}".`),
    })

  // Clears the confirmation banner so it does not linger over the map.
  useEffect(() => {
    if (!feedback) return
    const id = setTimeout(() => setFeedback(null), 4000)
    return () => clearTimeout(id)
  }, [feedback])

  function run(command: VoiceCommand) {
    setFeedback(`Heard: ${command.phrase}`)

    notify("ai-recommendation", {
      title: `Voice command: ${command.phrase}`,
      body: command.hint,
      category: "ai",
      silent: true,
    })

    if (PAGE_SCOPED.includes(command.id)) {
      dispatchVoiceCommand(command.id)
      return
    }

    const href = ROUTES[command.id]
    if (href) {
      // Listening through a route change leaves a mic running on a screen the
      // user has left, so a navigating command always ends the session.
      stop()
      navigate(href)
    }
  }

  return (
    // Clears the AI assistant button below it and, on mobile, the map legend
    // strip at the foot of the map card.
    <div
      className={cn(
        "fixed bottom-28 right-5 z-[70] flex flex-col items-end gap-2 sm:bottom-32",
        className,
      )}
    >
      {/* Transcript / feedback */}
      {(feedback || (listening && transcript) || error) && (
        <div
          role="status"
          className="max-w-[16rem] animate-pop-in rounded-2xl border border-border bg-[#0d1230]/97 px-3.5 py-2.5 text-xs shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] backdrop-blur-2xl"
        >
          {error ? (
            <p className="text-amber-300">{error}</p>
          ) : (
            <>
              <p className="font-medium text-foreground">{feedback ?? "Listening…"}</p>
              {transcript && !feedback && (
                <p className="mt-0.5 text-muted-foreground">&ldquo;{transcript}&rdquo;</p>
              )}
            </>
          )}
        </div>
      )}

      {/* Command list */}
      {open && (
        <div className="w-[15rem] animate-pop-in overflow-hidden rounded-2xl border border-border bg-[#0d1230]/97 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95)] backdrop-blur-2xl">
          <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-secondary">
              Voice commands
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close voice commands"
              className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>

          <ul className="max-h-64 overflow-y-auto p-1.5">
            {VOICE_COMMANDS.map((command) => (
              <li key={command.id}>
                <button
                  type="button"
                  onClick={() => run(command)}
                  className="w-full rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <span className="block text-xs font-medium text-foreground">
                    &ldquo;{command.phrase}&rdquo;
                  </span>
                  <span className="block text-[0.65rem] text-muted-foreground">
                    {command.hint}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {!supported && (
            <p className="border-t border-border/60 px-3.5 py-2 text-[0.65rem] leading-relaxed text-muted-foreground">
              Voice input isn&apos;t available in this browser. Tap a command
              instead.
            </p>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Show voice commands"
          className="flex size-9 items-center justify-center rounded-full border border-border bg-[#0d1230]/95 text-muted-foreground backdrop-blur-xl transition-colors hover:text-foreground"
        >
          <Radio className="size-4" />
        </button>

        <button
          type="button"
          onClick={supported ? toggle : () => setOpen(true)}
          aria-pressed={listening}
          aria-label={listening ? "Stop listening" : "Start voice commands"}
          className={cn(
            "relative flex size-12 items-center justify-center rounded-full text-white shadow-[0_0_28px_-6px_rgba(168,85,247,0.9)] transition-transform hover:scale-105",
            listening
              ? "bg-[linear-gradient(140deg,#EC4899,#F43F5E)]"
              : "bg-[linear-gradient(140deg,#A855F7,#EC4899)]",
          )}
        >
          {listening && (
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-ping rounded-full bg-rose-500/40"
            />
          )}
          {listening ? (
            <Mic className="relative size-5" />
          ) : (
            <MicOff className="relative size-5" />
          )}
        </button>
      </div>
    </div>
  )
}
