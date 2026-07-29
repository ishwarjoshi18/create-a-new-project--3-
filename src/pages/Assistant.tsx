import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Bot, Send, Sparkles, ShieldCheck, User } from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import { api, toErrorMessage } from "@/lib/api"
import { isAuthenticated } from "@/lib/auth"
import { useTranslation } from "@/src/i18n/useTranslation"

type Message = {
  id: string
  role: "user" | "assistant"
  text: string
  isEmergency?: boolean
  isError?: boolean
}

export default function AssistantPage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [checked, setChecked] = useState(false)
  // The intro message is seeded from the active language at mount. It is not
  // re-translated after a mid-conversation language switch — rewriting a chat
  // history the user has already read would be more confusing than leaving it.
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "intro",
      role: "assistant",
      text: t("assistant.intro"),
    },
  ])
  const [input, setInput] = useState("")
  const [typing, setTyping] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const suggestions = [
    t("assistant.suggestion1"),
    t("assistant.suggestion2"),
    t("assistant.suggestion3"),
    t("assistant.suggestion4"),
  ]

  useEffect(() => {
    if (!isAuthenticated()) {
      navigate("/login", { replace: true })
      return
    }
    setChecked(true)
  }, [navigate])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [messages, typing])

  async function send(text: string) {
    const value = text.trim()
    if (!value || typing) return

    const userMsg: Message = { id: `u-${Date.now()}`, role: "user", text: value }
    setMessages((m) => [...m, userMsg])
    setInput("")
    setTyping(true)

    try {
      // The backend grounds every answer in this user's real SHEild data.
      const { reply } = await api.askAssistant(value)

      setMessages((m) => [
        ...m,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: reply.answer,
          isEmergency: reply.isEmergency,
        },
      ])
    } catch (err) {
      // The assistant must always say something useful, even offline.
      setMessages((m) => [
        ...m,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: t("assistant.offlineFallback", { message: toErrorMessage(err) }),
          isError: true,
        },
      ])
    } finally {
      setTyping(false)
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    send(input)
  }

  if (!checked) {
    return (
      <main id="main" tabIndex={-1} className="flex min-h-screen items-center justify-center bg-background">
        <div className="size-10 animate-spin rounded-full border-2 border-primary/30 border-t-secondary" />
      </main>
    )
  }

  return (
    <AppPage
      title={t("assistant.title")}
      subtitle={t("assistant.subtitle")}
      icon={<Bot className="size-6 text-secondary" />}
    >
      <div className="flex flex-col rounded-2xl glass p-4 sm:p-6">
        <div
          ref={scrollRef}
          className="flex max-h-[52vh] min-h-[280px] flex-col gap-4 overflow-y-auto pr-1"
        >
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex animate-pop-in items-start gap-3 ${
                m.role === "user" ? "flex-row-reverse" : ""
              }`}
            >
              <span
                className={`flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ${
                  m.role === "user"
                    ? "bg-secondary/15 ring-secondary/40"
                    : "bg-primary/15 ring-primary/40"
                }`}
              >
                {m.role === "user" ? (
                  <User className="size-4 text-secondary" />
                ) : (
                  <Bot className="size-4 text-secondary" />
                )}
              </span>
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-[linear-gradient(120deg,#A855F7,#EC4899)] text-primary-foreground"
                    : "border border-border bg-input/30 text-foreground"
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}

          {typing && (
            <div className="flex animate-pop-in items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
                <Bot className="size-4 text-secondary" />
              </span>
              <div className="flex items-center gap-1.5 rounded-2xl border border-border bg-input/30 px-4 py-4">
                <span className="size-2 animate-bounce rounded-full bg-secondary [animation-delay:-0.3s]" />
                <span className="size-2 animate-bounce rounded-full bg-secondary [animation-delay:-0.15s]" />
                <span className="size-2 animate-bounce rounded-full bg-secondary" />
              </div>
            </div>
          )}
        </div>

        {messages.length <= 1 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="inline-flex items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary/5 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary/15"
              >
                <Sparkles className="size-3 text-secondary" />
                {s}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t("assistant.placeholder")}
            className="w-full rounded-xl border border-border bg-input/40 px-4 py-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-secondary/60"
          />
          <button
            type="submit"
            disabled={!input.trim() || typing}
            aria-label={t("assistant.sendMessage")}
            className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] text-primary-foreground shadow-[0_0_24px_-6px_rgba(168,85,247,0.8)] transition-all duration-300 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="size-5" />
          </button>
        </form>
      </div>

      <p className="mt-4 flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 text-secondary" />
        {t("assistant.immediateDanger")}
      </p>
    </AppPage>
  )
}
