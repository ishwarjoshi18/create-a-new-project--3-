// Floating AI assistant.
//
// Renders a glass action button on every authenticated screen and opens a
// sliding drawer rather than navigating away, so a question never costs the
// user their place in a journey.
//
// Context comes from endpoints that already exist: the active journey supplies
// journey context, the profile supplies safety context, and /api/ai/status
// reports which layer is answering. Nothing here is mocked.

import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useLocation } from "react-router-dom"
import {
  Bot,
  X,
  Send,
  Sparkles,
  Mic,
  MicOff,
  Trash2,
  AlertTriangle,
  Radar,
  ShieldCheck,
  Loader2,
  MessageSquare,
} from "lucide-react"

import { api, ApiError, toErrorMessage } from "@/lib/api"
import { useFocusTrap } from "@/lib/focus"
import { getUser, isAuthenticated } from "@/lib/auth"
import { cn } from "@/lib/utils"
import type { AiStatus, Journey } from "@/lib/types"

// Routes that must never show the assistant.
const HIDDEN_ON = [
  "/",
  "/login",
  "/signup",
  "/verify",
  "/guardian/login",
  "/guardian/signup",
  "/guardian/portal",
]

const HISTORY_KEY = "sheild.assistant.history"

type Message = {
  id: string
  role: "user" | "ai"
  text: string
  isEmergency?: boolean
  isError?: boolean
  at: number
}

const SUGGESTIONS = [
  "Is it safe to travel right now?",
  "What should I do if someone follows me?",
  "How do I add a guardian?",
  "Give me safety tips for travelling at night",
]

let messageSeq = 0
function nextId() {
  messageSeq += 1
  return `${Date.now()}-${messageSeq}`
}

export function AiAssistant() {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  // The trigger unmounts while the drawer is open, so focus cannot simply be
  // restored to the old node — it is re-focused here once it comes back.
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      triggerRef.current?.focus({ preventScroll: true })
    }
    wasOpenRef.current = open
  }, [open])

  // Auth is read per navigation rather than once, so signing out hides it.
  const visible =
    mounted &&
    isAuthenticated() &&
    !HIDDEN_ON.includes(location.pathname)

  useEffect(() => setMounted(true), [])

  // Close the drawer when the route changes underneath it.
  useEffect(() => setOpen(false), [location.pathname])

  if (!visible) return null

  return (
    <>
      {/* Hidden while the drawer is open: the button is anchored to the same
          bottom-right corner as the drawer's composer, and would sit on top of
          the send button and swallow its clicks. The drawer closes via its own
          X, Escape, or the scrim. */}
      {!open && (
        <FloatingButton
          ref={triggerRef}
          open={false}
          onClick={() => setOpen(true)}
        />
      )}
      <AssistantDrawer open={open} onClose={() => setOpen(false)} />
    </>
  )
}

const FloatingButton = forwardRef<
  HTMLButtonElement,
  { open: boolean; onClick: () => void }
>(function FloatingButton({ open, onClick }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={open ? "Close AI assistant" : "Open AI assistant"}
      aria-expanded={open}
      className={cn(
        "group fixed bottom-5 right-5 z-[70] flex size-14 items-center justify-center rounded-2xl backdrop-blur-xl transition-all duration-300 hover:scale-105 active:scale-95",
        "bg-[linear-gradient(135deg,rgba(168,85,247,0.95),rgba(236,72,153,0.95))]",
        "shadow-[0_12px_40px_-8px_rgba(168,85,247,0.9)] ring-1 ring-white/20",
        open && "rotate-90",
      )}
    >
      {/* Idle pulse, paused while open */}
      {!open && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse-ring rounded-2xl bg-primary/40"
        />
      )}
      <span className="relative text-white">
        {open ? <X className="size-6" /> : <Bot className="size-6" />}
      </span>
    </button>
  )
})

function AssistantDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [messages, setMessages] = useState<Message[]>(() => loadHistory())
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [listening, setListening] = useState(false)
  const [voiceError, setVoiceError] = useState("")

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  // Traps Tab inside the drawer and returns focus to the trigger on close.
  const panelRef = useFocusTrap<HTMLElement>(open)

  // ==========================================
  // Context (real data, loaded once the drawer opens)
  // ==========================================

  const [journey, setJourney] = useState<Journey | null>(null)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const user = getUser()

  useEffect(() => {
    if (!open) return
    let cancelled = false

    api
      .getAiStatus()
      .then(({ ai }) => !cancelled && setStatus(ai))
      .catch(() => {
        /* status is decorative; the assistant still works without it */
      })

    if (user?.sheildId) {
      api
        .getCurrentJourney(user.sheildId)
        .then(({ journey: active }) => !cancelled && setJourney(active))
        .catch((err) => {
          // 404 simply means no active journey.
          if (!(err instanceof ApiError && err.status === 404)) return
          if (!cancelled) setJourney(null)
        })
    }

    return () => {
      cancelled = true
    }
  }, [open, user?.sheildId])

  const emergency = journey?.status === "Emergency"

  // Persist so a refresh mid-journey does not lose the conversation.
  useEffect(() => {
    try {
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-40)))
    } catch {
      /* storage full or unavailable — history is best-effort */
    }
  }, [messages])

  // Auto-scroll to the newest message.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
  }, [messages, sending, open])

  // Escape closes; focus moves to the composer on open.
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, onClose])

  const send = useCallback(
    async (raw: string) => {
      const question = raw.trim()
      if (!question || sending) return

      setInput("")
      setMessages((prev) => [
        ...prev,
        { id: nextId(), role: "user", text: question, at: Date.now() },
      ])
      setSending(true)

      try {
        const { reply } = await api.askAssistant(question)
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            role: "ai",
            text: reply.answer,
            isEmergency: reply.isEmergency,
            at: Date.now(),
          },
        ])
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            role: "ai",
            text: `${toErrorMessage(
              err,
            )}\n\nIf this is an emergency, call 112 or use the SOS button now.`,
            isError: true,
            at: Date.now(),
          },
        ])
      } finally {
        setSending(false)
      }
    },
    [sending],
  )

  // ==========================================
  // Voice input (Web Speech API where available)
  // ==========================================

  const speechSupported = useMemo(
    () =>
      typeof window !== "undefined" &&
      !!((window as never as SpeechWindow).SpeechRecognition ||
        (window as never as SpeechWindow).webkitSpeechRecognition),
    [],
  )

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  function toggleVoice() {
    setVoiceError("")

    if (!speechSupported) {
      setVoiceError("Voice input isn't supported in this browser. Type instead.")
      return
    }

    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }

    const w = window as never as SpeechWindow
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!Ctor) return

    const recognition = new Ctor()
    recognition.lang = "en-IN"
    recognition.interimResults = true
    recognition.continuous = false

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim()
      setInput(transcript)
    }
    recognition.onerror = () => {
      setVoiceError("Couldn't hear that. Check microphone permission.")
      setListening(false)
    }
    recognition.onend = () => setListening(false)

    recognitionRef.current = recognition
    recognition.start()
    setListening(true)
  }

  useEffect(() => () => recognitionRef.current?.stop(), [])

  function clearChat() {
    setMessages([])
    try {
      sessionStorage.removeItem(HISTORY_KEY)
    } catch {
      /* ignore */
    }
  }

  return (
    <>
      {/* Scrim */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-[65] bg-background/60 backdrop-blur-sm transition-opacity duration-300",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="SHEild AI assistant"
        tabIndex={-1}
        // Off-screen is not hidden: without this the composer, suggestions and
        // header buttons stayed in the tab order behind the page.
        aria-hidden={!open}
        {...(!open ? { inert: "" as unknown as boolean } : {})}
        className={cn(
          "fixed inset-x-0 bottom-0 z-[68] flex max-h-[85vh] flex-col overflow-hidden rounded-t-3xl border-t backdrop-blur-2xl transition-transform duration-300 ease-out",
          "sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[26rem] sm:rounded-l-3xl sm:rounded-tr-none sm:border-l sm:border-t-0",
          emergency
            ? "border-rose-500/50 bg-[#1a0f1f]/97"
            : "border-border bg-[#0d1230]/97",
          open
            ? "translate-y-0 sm:translate-x-0"
            : "translate-y-full sm:translate-y-0 sm:translate-x-full",
        )}
      >
        <Header
          status={status}
          emergency={emergency}
          onClose={onClose}
          onClear={clearChat}
          hasMessages={messages.length > 0}
        />

        <ContextStrip journey={journey} user={user} emergency={emergency} />

        {/* Messages */}
        <div
          ref={scrollRef}
          className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4"
        >
          {messages.length === 0 && !sending && (
            <Welcome emergency={emergency} />
          )}

          {messages.map((m) => (
            <Bubble key={m.id} message={m} />
          ))}

          {sending && <Typing />}
        </div>

        {/* Suggestions */}
        {messages.length === 0 && (
          <div className="border-t border-border/60 px-4 py-3">
            <p className="mb-2 flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
              <Sparkles className="size-3 text-secondary" />
              Try asking
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="rounded-full border border-border bg-input/30 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:border-secondary/50 hover:text-foreground"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Composer */}
        <div className="border-t border-border/60 p-3">
          {voiceError && (
            <p className="mb-2 text-[0.7rem] text-amber-300">{voiceError}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void send(input)
            }}
            className="flex items-end gap-2"
          >
            <div className="flex flex-1 items-end gap-2 rounded-2xl border border-border bg-input/40 px-3 py-2 transition-colors focus-within:border-secondary/60">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    void send(input)
                  }
                }}
                rows={1}
                aria-label="Message the SHEild assistant"
                placeholder={
                  listening ? "Listening…" : "Ask about your safety…"
                }
                className="max-h-28 min-h-[1.5rem] w-full resize-none bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
              <button
                type="button"
                onClick={toggleVoice}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
                className={cn(
                  "mb-0.5 shrink-0 rounded-lg p-1.5 transition-colors",
                  listening
                    ? "bg-rose-500/20 text-rose-300"
                    : "text-secondary hover:bg-secondary/15",
                )}
              >
                {listening ? (
                  <span className="relative flex size-4 items-center justify-center">
                    <span className="absolute inset-0 animate-ping rounded-full bg-rose-400/60" />
                    <MicOff className="relative size-4" />
                  </span>
                ) : (
                  <Mic className="size-4" />
                )}
              </button>
            </div>

            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send message"
              className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#A855F7,#EC4899)] text-white shadow-[0_0_24px_-6px_rgba(168,85,247,0.9)] transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
            >
              {sending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
            </button>
          </form>
        </div>
      </aside>
    </>
  )
}

function Header({
  status,
  emergency,
  onClose,
  onClear,
  hasMessages,
}: {
  status: AiStatus | null
  emergency: boolean
  onClose: () => void
  onClear: () => void
  hasMessages: boolean
}) {
  // The deterministic engine always answers, so "online" is accurate even
  // when no LLM provider is configured.
  const online = status?.alwaysAvailable ?? true
  const label = status?.llmEnabled
    ? `${status.provider ?? "AI"} · live`
    : status
      ? "Safety engine"
      : "Connecting…"

  return (
    <header className="flex items-center gap-3 border-b border-border/60 px-4 py-3.5">
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-2xl",
          emergency
            ? "bg-rose-500/20 ring-1 ring-rose-500/40"
            : "bg-[linear-gradient(135deg,#A855F7,#EC4899)]",
        )}
      >
        <Bot className={cn("size-5", emergency ? "text-rose-300" : "text-white")} />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold tracking-tight">SHEild Assistant</p>
        <p className="flex items-center gap-1.5 text-[0.7rem] text-muted-foreground">
          <span
            className={cn(
              "size-1.5 rounded-full",
              online ? "bg-emerald-400" : "bg-muted-foreground",
            )}
          />
          {label}
        </p>
      </div>

      {hasMessages && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear chat"
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          <Trash2 className="size-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close assistant"
        className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </header>
  )
}

// Journey + safety context, so the user can see what the assistant knows.
function ContextStrip({
  journey,
  user,
  emergency,
}: {
  journey: Journey | null
  user: ReturnType<typeof getUser>
  emergency: boolean
}) {
  const chips: { icon: React.ReactNode; label: string; tone?: string }[] = []

  if (emergency) {
    chips.push({
      icon: <AlertTriangle className="size-3" />,
      label: "Emergency active",
      tone: "border-rose-500/50 bg-rose-500/15 text-rose-200",
    })
  } else if (journey) {
    chips.push({
      icon: <Radar className="size-3" />,
      label: `Travelling · ${journey.riskLevel ?? "—"} risk`,
      tone: "border-secondary/40 bg-secondary/10 text-secondary",
    })
  }

  if (journey?.destination?.address) {
    chips.push({
      icon: <Radar className="size-3" />,
      label: `To ${journey.destination.address.split(",")[0]}`,
    })
  }

  if (user?.trustScore != null) {
    chips.push({
      icon: <ShieldCheck className="size-3" />,
      label: `Trust ${user.trustScore}`,
    })
  }

  if (user?.guardianIds?.length) {
    chips.push({
      icon: <ShieldCheck className="size-3" />,
      label: `${user.guardianIds.length} guardian${
        user.guardianIds.length === 1 ? "" : "s"
      }`,
    })
  }

  if (!chips.length) return null

  return (
    <div className="flex flex-wrap gap-1.5 border-b border-border/60 px-4 py-2.5">
      {chips.map((chip) => (
        <span
          key={chip.label}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.65rem] font-medium",
            chip.tone ?? "border-border bg-input/30 text-muted-foreground",
          )}
        >
          {chip.icon}
          {chip.label}
        </span>
      ))}
    </div>
  )
}

function Welcome({ emergency }: { emergency: boolean }) {
  return (
    <div className="py-6 text-center">
      <span
        className={cn(
          "mx-auto flex size-14 items-center justify-center rounded-2xl",
          emergency
            ? "bg-rose-500/15 ring-1 ring-rose-500/40"
            : "bg-primary/15 ring-1 ring-primary/40",
        )}
      >
        <MessageSquare
          className={cn("size-6", emergency ? "text-rose-300" : "text-secondary")}
        />
      </span>
      <p className="mt-3 text-sm font-medium text-foreground">
        {emergency ? "I'm here — help is on the way" : "How can I help you stay safe?"}
      </p>
      <p className="mx-auto mt-1.5 max-w-[16rem] text-xs leading-relaxed text-muted-foreground">
        {emergency
          ? "Your guardians have been alerted. Ask me what to do next."
          : "Ask about your route, your guardians, or what to do in a situation."}
      </p>
    </div>
  )
}

function Bubble({ message }: { message: Message }) {
  const mine = message.role === "user"

  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] animate-pop-in whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
          mine
            ? "rounded-br-md bg-[linear-gradient(135deg,#A855F7,#EC4899)] text-white"
            : message.isEmergency
              ? "rounded-bl-md border border-rose-500/50 bg-rose-500/12 text-rose-100"
              : message.isError
                ? "rounded-bl-md border border-amber-400/40 bg-amber-400/10 text-amber-100"
                : "rounded-bl-md border border-border bg-input/30 text-foreground",
        )}
      >
        {message.isEmergency && (
          <p className="mb-1.5 flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-wide text-rose-300">
            <AlertTriangle className="size-3" />
            Emergency guidance
          </p>
        )}
        {message.text}
      </div>
    </div>
  )
}

function Typing() {
  return (
    <div className="flex justify-start">
      <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-border bg-input/30 px-4 py-3">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 animate-bounce rounded-full bg-secondary"
            style={{ animationDelay: `${delay}ms`, animationDuration: "1s" }}
          />
        ))}
      </div>
    </div>
  )
}

function loadHistory(): Message[] {
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Message[]) : []
  } catch {
    return []
  }
}

// ==========================================
// Minimal Web Speech typings
// ==========================================
//
// Declared locally because the DOM lib does not ship them and the API is
// vendor-prefixed in most browsers.

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  continuous: boolean
  start: () => void
  stop: () => void
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
}

type SpeechResultEvent = {
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}

type SpeechWindow = {
  SpeechRecognition?: new () => SpeechRecognitionLike
  webkitSpeechRecognition?: new () => SpeechRecognitionLike
}
