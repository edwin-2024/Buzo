import { useCallback, useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { AnimatePresence, motion } from "motion/react"
import {
  Bot,
  CreditCard,
  Loader2,
  LogIn,
  MessageCircle,
  RotateCcw,
  Send,
  User,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { API_BASE_URL } from "@/lib/env"
import { EASE_OUT, prefersReducedMotion } from "@/lib/motion"
import { useAuthStore } from "@/stores/auth.store"
import { cn } from "@/lib/utils"

interface ToolPayload {
  tool?: string
  data?: {
    tripId?: string
    error?: string
  }
}

interface Message {
  role: "user" | "assistant"
  content: string
  toolData?: ToolPayload | null
  requiresAuth?: boolean
}

const STORAGE_KEY = "buzo-chat-history"

const INITIAL_MESSAGE: Message = {
  role: "assistant",
  content:
    "Hi! I'm Buzo's transit assistant. Ask me about routes, departure times, or seat availability.",
}

const QUICK_PROMPTS = [
  "What buses run to Airport?",
  "Departures from Majestic",
  "Seats on the next trip",
] as const

function sanitizeToolPayload(raw: unknown): ToolPayload | null {
  if (!raw || typeof raw !== "object") return null
  const record = raw as Record<string, unknown>
  const tool = typeof record.tool === "string" ? record.tool : undefined
  let data: ToolPayload["data"]
  if (record.data && typeof record.data === "object") {
    const rawData = record.data as Record<string, unknown>
    data = {
      tripId: typeof rawData.tripId === "string" ? rawData.tripId : undefined,
      error: typeof rawData.error === "string" ? rawData.error : undefined,
    }
  }
  return tool || data ? { tool, data } : null
}

function parseStoredMessages(raw: unknown): Message[] {
  if (!Array.isArray(raw)) return []
  const valid: Message[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const record = item as Record<string, unknown>
    if (record.role !== "user" && record.role !== "assistant") continue
    if (typeof record.content !== "string") continue
    valid.push({
      role: record.role,
      content: record.content,
      toolData: sanitizeToolPayload(record.toolData),
      requiresAuth:
        typeof record.requiresAuth === "boolean"
          ? record.requiresAuth
          : undefined,
    })
  }
  return valid
}

function renderFormattedContent(text: string) {
  if (!text) return null
  const lines = text.split("\n")
  return lines.map((line, lIdx) => {
    const trimmed = line.trim()
    const isBullet = trimmed.startsWith("- ") || trimmed.startsWith("* ")
    const content = isBullet ? trimmed.substring(2) : line

    const parts = content.split(/(\*\*.*?\*\*)/g)
    const parsedLine = parts.map((part, pIdx) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <strong key={pIdx} className="font-semibold">
            {part.slice(2, -2)}
          </strong>
        )
      }
      return part
    })

    if (isBullet) {
      return (
        <div key={lIdx} className="flex items-start gap-1.5 pl-1">
          <span className="shrink-0 font-bold text-primary-ink">•</span>
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
            {parsedLine}
          </span>
        </div>
      )
    }

    if (trimmed === "") {
      return <div key={lIdx} className="h-1.5" aria-hidden="true" />
    }

    return (
      <div key={lIdx} className="break-words [overflow-wrap:anywhere]">
        {parsedLine}
      </div>
    )
  })
}

export function ChatbotWidget() {
  const navigate = useNavigate()
  const location = useLocation()
  const reduceMotion = prefersReducedMotion()
  const isBookingRoute = location.pathname.startsWith("/booking/")
  const userId = useAuthStore((s) => s.user?.id ?? null)

  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = parseStoredMessages(JSON.parse(saved))
        if (parsed.length > 0) return parsed
      }
    } catch {
      // ignore malformed storage
    }
    return [INITIAL_MESSAGE]
  })
  const [input, setInput] = useState("")
  const [isLoading, setIsLoading] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const persistTimerRef = useRef<number | null>(null)
  const messagesRef = useRef<Message[]>(messages)
  const isLoadingRef = useRef<boolean>(isLoading)
  const prevUserIdRef = useRef<string | null>(userId)

  const updateMessages = useCallback(
    (updater: Message[] | ((prev: Message[]) => Message[])) => {
      const next =
        typeof updater === "function" ? updater(messagesRef.current) : updater
      messagesRef.current = next
      setMessages(next)
    },
    []
  )

  const updateLoading = useCallback((next: boolean) => {
    isLoadingRef.current = next
    setIsLoading(next)
  }, [])

  const flushHistoryNow = useCallback((items: Message[]) => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      // ignore storage quota errors
    }
  }, [])

  // Debounced localStorage persistence (avoids JSON.stringify on every SSE token)
  useEffect(() => {
    if (messages.length === 0) return
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
    }
    persistTimerRef.current = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(messages))
      } catch {
        // ignore storage errors
      }
      persistTimerRef.current = null
    }, 400)

    return () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current)
        persistTimerRef.current = null
      }
    }
  }, [messages])

  // Abort active SSE stream on unmount
  useEffect(() => {
    return () => {
      const controller = abortControllerRef.current
      abortControllerRef.current = null
      controller?.abort()
    }
  }, [])

  // Close drawer on Escape
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false)
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen])

  // Only scroll when drawer is open, respecting reduced motion
  useEffect(() => {
    if (!isOpen) return
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    })
  }, [messages, isLoading, isOpen])

  const resetConversation = useCallback(() => {
    const controller = abortControllerRef.current
    abortControllerRef.current = null
    controller?.abort()
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignore storage errors
    }
    setInput("")
    updateLoading(false)
    updateMessages([INITIAL_MESSAGE])
  }, [updateLoading, updateMessages])

  // Reset conversation and cancel active streams on logout or account switch
  useEffect(() => {
    const prevUserId = prevUserIdRef.current
    prevUserIdRef.current = userId
    if (prevUserId !== null && prevUserId !== userId) {
      resetConversation()
    }
  }, [userId, resetConversation])

  const handleClearHistory = () => {
    resetConversation()
  }

  const sendMessage = useCallback(
    async (text: string) => {
      const userMsg = text.trim()
      if (!userMsg || isLoadingRef.current) return

      setInput("")
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      const history = messagesRef.current
        .filter((m) => m.content && m.content.trim() !== "")
        .map((m) => ({ role: m.role, content: m.content }))

      updateMessages((prev) => [
        ...prev,
        { role: "user", content: userMsg },
        { role: "assistant", content: "", toolData: null },
      ])
      updateLoading(true)

      try {
        const token = useAuthStore.getState().token
        const response = await fetch(`${API_BASE_URL}/chat`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ message: userMsg, history }),
        })

        if (response.status === 401) {
          useAuthStore.getState().logout()
          updateMessages((prev) => [
            ...prev.slice(0, -1),
            {
              role: "assistant",
              content:
                "Log in to continue with bookings and personalized assistance.",
              requiresAuth: true,
            },
          ])
          return
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const reader = response.body?.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        let streamDone = false

        if (reader) {
          while (!streamDone) {
            const { done, value } = await reader.read()
            if (done) break

            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split("\n")
            buffer = lines.pop() || ""

            for (const line of lines) {
              if (!line.startsWith("data: ")) continue
              const dataStr = line.substring(6).trim()
              if (dataStr === "[DONE]") {
                streamDone = true
                break
              }

              try {
                const parsed = JSON.parse(dataStr) as {
                  error?: string
                  tool?: string
                  data?: ToolPayload["data"]
                  response?: string
                }

                if (parsed.error) {
                  updateMessages((prev) => [
                    ...prev.slice(0, -1),
                    {
                      role: "assistant",
                      content: `Error: ${parsed.error}`,
                    },
                  ])
                } else if (parsed.tool) {
                  updateMessages((prev) => {
                    if (prev.length === 0) return prev
                    const next = [...prev]
                    next[next.length - 1] = {
                      ...next[next.length - 1],
                      toolData: sanitizeToolPayload({
                        tool: parsed.tool,
                        data: parsed.data,
                      }),
                    }
                    return next
                  })
                } else if (typeof parsed.response === "string" && parsed.response) {
                  const chunk = parsed.response
                  updateMessages((prev) => {
                    if (prev.length === 0) return prev
                    const next = [...prev]
                    const last = next[next.length - 1]
                    next[next.length - 1] = {
                      ...last,
                      content: last.content + chunk,
                    }
                    return next
                  })
                }
              } catch {
                // ignore partial chunk JSON
              }
            }
          }
        }
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") return
        console.error("Chat error:", error)
        updateMessages((prev) => {
          const next = [...prev]
          if (
            next.length > 0 &&
            next[next.length - 1].role === "assistant" &&
            !next[next.length - 1].content
          ) {
            next[next.length - 1] = {
              role: "assistant",
              content:
                "Sorry, I'm having trouble connecting right now. Please try again.",
            }
            return next
          }
          return [
            ...prev,
            {
              role: "assistant",
              content:
                "Sorry, I'm having trouble connecting right now. Please try again.",
            },
          ]
        })
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
          updateLoading(false)
          flushHistoryNow(messagesRef.current)
        }
      }
    },
    [flushHistoryNow, updateLoading, updateMessages]
  )

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    void sendMessage(input)
  }

  const isFreshChat = messages.length <= 1 && !isLoading

  return (
    <>
      {/* Floating Launcher (shifts above mobile sticky bar on /booking/*) */}
      <AnimatePresence>
        {!isOpen && (
          <motion.div
            key="chat-launcher"
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "scale(0.92)" }
            }
            animate={{ opacity: 1, transform: "scale(1)" }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "scale(0.92)" }
            }
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className={cn(
              "fixed right-4 z-50 origin-bottom-right sm:bottom-6 sm:right-6",
              isBookingRoute ? "bottom-24 sm:bottom-6" : "bottom-4"
            )}
          >
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              className="btn-tactile relative flex h-13 w-13 items-center justify-center rounded-full border border-primary/20 bg-primary text-primary-foreground shadow-lg hover:bg-primary/92 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              title="Open Buzo assistant"
              aria-label="Open Buzo assistant"
            >
              <MessageCircle className="h-5 w-5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Accessible Chat Dialog */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="chat-window"
            role="dialog"
            aria-modal="false"
            aria-label="Buzo assistant"
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "scale(0.95) translateY(8px)" }
            }
            animate={{ opacity: 1, transform: "scale(1) translateY(0px)" }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "scale(0.95) translateY(8px)" }
            }
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className={cn(
              "fixed right-4 z-50 flex h-[520px] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] origin-bottom-right flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:bottom-6 sm:right-6 sm:w-[390px]",
              isBookingRoute ? "bottom-24 sm:bottom-6" : "bottom-4"
            )}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between bg-primary px-4 py-3.5 text-primary-foreground">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold leading-tight">
                    Buzo assistant
                  </h3>
                  <p className="truncate text-xs text-primary-foreground/85">
                    Routes, schedules &amp; seats
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={handleClearHistory}
                  title="Clear conversation"
                  aria-label="Clear conversation"
                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Close assistant"
                  aria-label="Close assistant"
                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-lg text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
              {messages
                .filter((msg) => msg.role === "user" || msg.content)
                .map((msg, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      "flex items-end gap-2",
                      msg.role === "user" && "flex-row-reverse"
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                        msg.role === "user"
                          ? "bg-primary/15 text-primary-ink"
                          : "bg-secondary text-muted-foreground"
                      )}
                    >
                      {msg.role === "user" ? (
                        <User className="h-3.5 w-3.5" />
                      ) : (
                        <Bot className="h-3.5 w-3.5 text-primary-ink" />
                      )}
                    </div>
                    <div
                      className={cn(
                        "min-w-0 max-w-[82%] space-y-1 rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words [overflow-wrap:anywhere]",
                        msg.role === "user"
                          ? "rounded-br-sm bg-primary text-primary-foreground"
                          : "rounded-bl-sm bg-secondary text-foreground"
                      )}
                    >
                      {renderFormattedContent(msg.content)}

                      {msg.requiresAuth && (
                        <div className="pt-2">
                          <Button
                            size="sm"
                            className="w-full gap-1.5 font-semibold"
                            onClick={() => {
                              setIsOpen(false)
                              navigate("/login")
                            }}
                          >
                            <LogIn className="h-3.5 w-3.5" />
                            Log in
                          </Button>
                        </div>
                      )}

                      {msg.toolData?.tool === "bookSeat" &&
                        msg.toolData?.data?.tripId &&
                        !msg.toolData?.data?.error && (
                          <div className="pt-2">
                            <Button
                              size="sm"
                              className="w-full gap-1.5 font-semibold"
                              onClick={() => {
                                const targetTripId = msg.toolData?.data?.tripId
                                if (!targetTripId) return
                                toast.info("Opening checkout...")
                                setIsOpen(false)
                                navigate(`/payment?tripId=${targetTripId}`)
                              }}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              Proceed to payment
                            </Button>
                          </div>
                        )}
                    </div>
                  </div>
                ))}

              {isLoading &&
                (!messages.length ||
                  messages[messages.length - 1].role !== "assistant" ||
                  !messages[messages.length - 1].content) && (
                  <div className="flex items-end gap-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-primary-ink">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-sm bg-secondary px-3.5 py-2.5 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Thinking...</span>
                    </div>
                  </div>
                )}

              <div ref={messagesEndRef} />
            </div>

            {/* Quick Prompts */}
            {isFreshChat && (
              <div className="shrink-0 space-y-1.5 border-t border-border bg-secondary/35 px-3 py-2.5">
                <span className="block px-1 text-xs font-medium text-muted-foreground">
                  Quick prompts
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isLoading}
                      onClick={() => void sendMessage(prompt)}
                      className="btn-tactile rounded-full border border-border bg-card px-2.5 py-1 text-left text-xs font-medium text-primary-ink hover:border-primary/40 hover:bg-accent disabled:opacity-50 cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Input */}
            <div className="shrink-0 border-t border-border bg-background p-3">
              <form onSubmit={handleSend} className="flex gap-2">
                <Input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about buses, routes..."
                  aria-label="Ask Buzo assistant"
                  className="rounded-full border-border bg-secondary/60 text-foreground placeholder:text-muted-foreground"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!input.trim() || isLoading}
                  aria-label="Send message"
                  className="h-10 w-10 shrink-0 rounded-full"
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
