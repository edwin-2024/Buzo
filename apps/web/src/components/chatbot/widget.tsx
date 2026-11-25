import { useState, useRef, useEffect, useCallback } from "react"
import { useNavigate } from "react-router-dom"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import {
  MessageCircle,
  X,
  Send,
  Bot,
  User,
  Loader2,
  RotateCcw,
  LogIn,
  CreditCard,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAuthStore } from "@/stores/auth.store"

interface Message {
  role: "user" | "assistant"
  content: string
  toolData?: any
  requiresAuth?: boolean
}

const INITIAL_MESSAGE: Message = {
  role: "assistant",
  content:
    "Hi there! I'm Buzo's AI assistant. I can help you find buses, check schedules, or answer questions about your trip. How can I help you today?",
}

const QUICK_PROMPTS = [
  "What buses are running to Airport?",
  "Find buses leaving from Majestic",
  "Check available seats on next trip",
]

const EASE_OUT = [0.23, 1, 0.32, 1] as const

function renderFormattedContent(text: string) {
  if (!text) return null
  const lines = text.split("\n")
  return lines.map((line, lIdx) => {
    const isBullet = line.trim().startsWith("- ") || line.trim().startsWith("* ")
    const content = isBullet ? line.trim().substring(2) : line

    const parts = content.split(/(\*\*.*?\*\*)/g)
    const parsedLine = parts.map((part, pIdx) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <strong key={pIdx} className="font-extrabold">
            {part.slice(2, -2)}
          </strong>
        )
      }
      return part
    })

    if (isBullet) {
      return (
        <div key={lIdx} className="flex items-start gap-1.5 my-0.5 pl-1">
          <span className="text-primary font-black shrink-0">•</span>
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
            {parsedLine}
          </span>
        </div>
      )
    }

    return (
      <div
        key={lIdx}
        className={`${
          line.trim() === "" ? "h-2" : "my-0.5"
        } break-words [overflow-wrap:anywhere]`}
      >
        {parsedLine}
      </div>
    )
  })
}

export function ChatbotWidget() {
  const navigate = useNavigate()
  const prefersReducedMotion = useReducedMotion()

  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem("buzo-chat-history")
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      } catch {
        // ignore invalid localStorage JSON
      }
    }
    return [INITIAL_MESSAGE]
  })
  const [input, setInput] = useState("")
  const [isLoading, setIsLoading] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [])

  // Persist messages to localStorage
  useEffect(() => {
    if (messages.length > 0) {
      localStorage.setItem("buzo-chat-history", JSON.stringify(messages))
    }
  }, [messages])

  const handleClearHistory = () => {
    localStorage.removeItem("buzo-chat-history")
    setMessages([INITIAL_MESSAGE])
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, isLoading, isOpen, scrollToBottom])

  const sendMessage = useCallback(
    async (text: string) => {
      const userMsg = text.trim()
      if (!userMsg || isLoading) return

      setInput("")

      const history = messages
        .filter((m) => m.content && m.content.trim() !== "")
        .map((m) => ({ role: m.role, content: m.content }))

      setMessages((prev) => [...prev, { role: "user", content: userMsg }])
      setIsLoading(true)

      try {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: "", toolData: null },
        ])

        const token = useAuthStore.getState().token

        const response = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            message: userMsg,
            history,
          }),
        })

        if (response.status === 401) {
          useAuthStore.getState().logout()
          setMessages((prev) => [
            ...prev.slice(0, -1),
            {
              role: "assistant",
              content:
                "You need to be logged in to continue with bookings and personalized assistance.",
              requiresAuth: true,
            },
          ])
          return
        }

        if (!response.ok) {
          throw new Error(`Error: ${response.status}`)
        }

        const reader = response.body?.getReader()
        const decoder = new TextDecoder()
        let buffer = ""

        if (reader) {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break

            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split("\n")
            buffer = lines.pop() || ""

            for (const line of lines) {
              if (line.startsWith("data: ")) {
                const dataStr = line.substring(6).trim()
                if (dataStr === "[DONE]") break

                try {
                  const parsed = JSON.parse(dataStr)

                  if (parsed.error) {
                    setMessages((prev) => [
                      ...prev.slice(0, -1),
                      {
                        role: "assistant",
                        content: `Error: ${parsed.error}`,
                      },
                    ])
                  } else if (parsed.tool) {
                    setMessages((prev) => {
                      const newMsgs = [...prev]
                      newMsgs[newMsgs.length - 1] = {
                        ...newMsgs[newMsgs.length - 1],
                        toolData: parsed,
                      }
                      return newMsgs
                    })
                  } else if (parsed.response) {
                    setMessages((prev) => {
                      const newMsgs = [...prev]
                      const last = newMsgs[newMsgs.length - 1]
                      newMsgs[newMsgs.length - 1] = {
                        ...last,
                        content: last.content + parsed.response,
                      }
                      return newMsgs
                    })
                  }
                } catch {
                  // ignore parse error for partial chunk
                }
              }
            }
          }
        }
      } catch (error) {
        console.error("Chat error:", error)
        setMessages((prev) => {
          const newMsgs = [...prev]
          if (
            newMsgs.length > 0 &&
            newMsgs[newMsgs.length - 1].role === "assistant" &&
            !newMsgs[newMsgs.length - 1].content
          ) {
            newMsgs[newMsgs.length - 1] = {
              role: "assistant",
              content:
                "Sorry, I'm having trouble right now. Please try again in a moment.",
            }
            return newMsgs
          }
          return [
            ...prev,
            {
              role: "assistant",
              content:
                "Sorry, I'm having trouble right now. Please try again in a moment.",
            },
          ]
        })
      } finally {
        setIsLoading(false)
      }
    },
    [isLoading, messages]
  )

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault()
    void sendMessage(input)
  }

  const isFreshChat = messages.length <= 1 && !isLoading

  return (
    <>
      {/* Floating Launcher Button */}
      <AnimatePresence>
        {!isOpen && (
          <motion.div
            key="chat-launcher"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.94 }
            }
            animate={{ opacity: 1, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.94 }
            }
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex items-center gap-2 group origin-bottom-right"
          >
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
              onClick={() => setIsOpen(true)}
              className="relative h-14 w-14 rounded-full shadow-2xl flex items-center justify-center text-primary-foreground transition-transform duration-150 hover:scale-105 bg-gradient-to-tr from-primary to-blue-500 shadow-primary/30 cursor-pointer"
              title="Ask Buzo AI Transit Assistant"
              aria-label="Open Buzo AI Transit Assistant"
            >
              <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-background" />
              </span>
              <MessageCircle className="h-6 w-6" />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="chat-window"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.94, y: 8 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.94, y: 8 }
            }
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 w-[calc(100vw-2rem)] sm:w-[400px] h-[550px] max-h-[calc(100vh-32px)] origin-bottom-right bg-card border border-border/80 rounded-3xl shadow-2xl flex flex-col z-50 overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 px-5 flex items-center justify-between text-white bg-gradient-to-r from-primary via-blue-600 to-indigo-600 shadow-xs shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="bg-white/20 p-2 rounded-xl backdrop-blur-xs shrink-0">
                  <Bot className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm flex items-center gap-1.5 truncate">
                    Buzo AI Assistant
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  </h3>
                  <p className="text-[11px] opacity-90 font-medium truncate">
                    Real-time Bus &amp; Route Concierge
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  className="text-white/80 hover:text-white hover:bg-white/20 rounded-xl h-8 w-8 flex items-center justify-center transition-colors cursor-pointer"
                  onClick={handleClearHistory}
                  title="Clear conversation"
                  aria-label="Clear conversation"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className="text-white/80 hover:text-white hover:bg-white/20 rounded-xl h-8 w-8 flex items-center justify-center transition-colors cursor-pointer"
                  onClick={() => setIsOpen(false)}
                  title="Close chat"
                  aria-label="Close chat"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages
                .filter((msg) => msg.role === "user" || msg.content)
                .map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex items-end gap-2 ${
                      msg.role === "user" ? "flex-row-reverse" : ""
                    }`}
                  >
                    <div
                      className={`shrink-0 h-7 w-7 rounded-full flex items-center justify-center ${
                        msg.role === "user"
                          ? "bg-primary/20 text-primary"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {msg.role === "user" ? (
                        <User className="h-3.5 w-3.5" />
                      ) : (
                        <Bot className="h-3.5 w-3.5 text-primary" />
                      )}
                    </div>
                    <div
                      className={`rounded-2xl px-4 py-2.5 max-w-[82%] min-w-0 text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                        msg.role === "user"
                          ? "bg-primary text-primary-foreground rounded-br-sm shadow-xs"
                          : "bg-muted text-foreground rounded-bl-sm"
                      }`}
                    >
                      {renderFormattedContent(msg.content)}

                      {/* Direct 401 Log In Button */}
                      {msg.requiresAuth && (
                        <div className="mt-3">
                          <Button
                            size="sm"
                            className="w-full gap-1.5 font-semibold"
                            onClick={() => {
                              setIsOpen(false)
                              navigate("/login")
                            }}
                          >
                            <LogIn className="w-3.5 h-3.5" /> Log In
                          </Button>
                        </div>
                      )}

                      {/* Checkout Navigation Injection */}
                      {msg.toolData?.tool === "bookSeat" &&
                        msg.toolData?.data?.tripId &&
                        !msg.toolData?.data?.error && (
                          <div className="mt-3">
                            <Button
                              size="sm"
                              className="w-full bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5 font-semibold"
                              onClick={() => {
                                const targetTripId = msg.toolData.data.tripId
                                toast.info("Opening secure checkout...")
                                setIsOpen(false)
                                navigate(`/payment?tripId=${targetTripId}`)
                              }}
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Proceed to Payment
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
                    <div className="shrink-0 h-7 w-7 rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                    <div className="bg-muted rounded-2xl rounded-bl-sm px-4 py-3 flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-muted-foreground/60 animate-bounce" />
                      <div
                        className="w-2 h-2 rounded-full bg-muted-foreground/60 animate-bounce"
                        style={{ animationDelay: "0.15s" }}
                      />
                      <div
                        className="w-2 h-2 rounded-full bg-muted-foreground/60 animate-bounce"
                        style={{ animationDelay: "0.3s" }}
                      />
                    </div>
                  </div>
                )}

              <div ref={messagesEndRef} />
            </div>

            {/* Compact Quick Prompts Row (Fresh Chat) */}
            {isFreshChat && (
              <div className="px-3 py-2 border-t border-border/50 bg-muted/20 space-y-1.5 shrink-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block px-1">
                  Quick prompts
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isLoading}
                      onClick={() => void sendMessage(prompt)}
                      className="text-[11px] bg-background hover:bg-primary/10 text-primary border border-primary/20 px-2.5 py-1 rounded-full transition-colors text-left font-medium shadow-2xs cursor-pointer disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Input Area */}
            <div className="p-3 border-t border-border/60 bg-background shrink-0">
              <form onSubmit={handleSend} className="flex gap-2">
                <Input
                  placeholder="Ask about buses, routes..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  className="rounded-full bg-muted border-transparent focus-visible:ring-primary text-foreground placeholder:text-muted-foreground"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!input.trim() || isLoading}
                  className="rounded-full shrink-0 h-10 w-10"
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
