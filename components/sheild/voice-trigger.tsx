import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Mic, MicOff, Siren, Navigation, Users, LifeBuoy } from "lucide-react"

type Command = {
  phrase: string
  label: string
  icon: React.ReactNode
  action: () => void
  match: string[]
}

export function VoiceTrigger({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate()
  const [listening, setListening] = useState(false)
  const [supported, setSupported] = useState(true)
  const [heard, setHeard] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const recognitionRef = useRef<any>(null)

  const commands: Command[] = [
    {
      phrase: "Help",
      label: "Trigger help",
      icon: <LifeBuoy className="size-4" />,
      action: () => navigate("/sos"),
      match: ["help"],
    },
    {
      phrase: "Send SOS",
      label: "Emergency SOS",
      icon: <Siren className="size-4" />,
      action: () => navigate("/sos"),
      match: ["sos", "emergency"],
    },
    {
      phrase: "Start Journey",
      label: "Begin a journey",
      icon: <Navigation className="size-4" />,
      action: () => navigate("/start-journey"),
      match: ["start journey", "journey", "navigate"],
    },
    {
      phrase: "Call Guardian",
      label: "Reach your circle",
      icon: <Users className="size-4" />,
      action: () => navigate("/guardian"),
      match: ["call guardian", "guardian", "circle"],
    },
  ]

  useEffect(() => {
    if (typeof window === "undefined") return
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition
    if (!SR) {
      setSupported(false)
      return
    }
    const recognition = new SR()
    recognition.continuous = false
    recognition.interimResults = false
    recognition.lang = "en-US"
    recognition.onresult = (event: any) => {
      const transcript = String(event.results[0][0].transcript || "").toLowerCase()
      setHeard(transcript)
      runMatch(transcript)
    }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => setListening(false)
    recognitionRef.current = recognition
    return () => {
      try {
        recognition.stop()
      } catch {
        // ignore
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function runMatch(transcript: string) {
    const found = commands.find((c) =>
      c.match.some((m) => transcript.includes(m)),
    )
    if (found) {
      setFeedback(`Command recognized: ${found.phrase}`)
      setTimeout(() => found.action(), 900)
    } else {
      setFeedback("No matching command. Try one of the options below.")
    }
  }

  function toggleListening() {
    if (!supported || !recognitionRef.current) {
      setListening((v) => !v)
      setFeedback(
        listening
          ? null
          : "Voice input unavailable on this device. Tap a command below.",
      )
      return
    }
    if (listening) {
      recognitionRef.current.stop()
      setListening(false)
    } else {
      setHeard(null)
      setFeedback(null)
      try {
        recognitionRef.current.start()
        setListening(true)
      } catch {
        setListening(false)
      }
    }
  }

  function runCommand(c: Command) {
    setHeard(c.phrase.toLowerCase())
    setFeedback(`Command recognized: ${c.phrase}`)
    setTimeout(() => c.action(), 700)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col items-center text-center">
        <button
          type="button"
          onClick={toggleListening}
          aria-pressed={listening}
          className={`relative flex size-20 items-center justify-center rounded-full ring-1 transition-all duration-300 ${
            listening
              ? "bg-secondary/20 ring-secondary/60"
              : "bg-primary/15 ring-primary/40 hover:scale-105"
          }`}
        >
          {listening && (
            <span className="absolute size-20 animate-ping rounded-full bg-secondary/25" />
          )}
          {listening ? (
            <Mic className="size-8 text-secondary" />
          ) : (
            <MicOff className="size-8 text-secondary" />
          )}
        </button>
        <p className="mt-4 text-sm font-medium text-foreground">
          {listening ? "Listening…" : "Tap to speak"}
        </p>
        {heard && (
          <p className="mt-1 text-xs text-muted-foreground">
            Heard: <span className="text-foreground">&ldquo;{heard}&rdquo;</span>
          </p>
        )}
        {feedback && (
          <p className="mt-2 animate-pop-in rounded-full bg-secondary/10 px-4 py-1.5 text-xs font-medium text-secondary">
            {feedback}
          </p>
        )}
      </div>

      <div>
        {!compact && (
          <p className="mb-2 text-center text-xs uppercase tracking-wide text-muted-foreground">
            Voice commands
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {commands.map((c) => (
            <button
              key={c.phrase}
              type="button"
              onClick={() => runCommand(c)}
              className="flex items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:border-secondary/50 hover:bg-secondary/10"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-secondary ring-1 ring-primary/40">
                {c.icon}
              </span>
              <span className="leading-tight">
                {c.phrase}
                <span className="block text-xs font-normal text-muted-foreground">
                  {c.label}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
