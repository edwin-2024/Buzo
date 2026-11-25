import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { motion } from "motion/react"
import { Navigation, Loader2, Eye, EyeOff, Zap, ExternalLink, ShieldCheck } from "lucide-react"

import { useAuthStore } from "../stores/auth.store"
import { api } from "../lib/axios"
import { ModeToggle } from "../components/mode-toggle"

const WEB_URL = import.meta.env.VITE_WEB_URL || "http://localhost:5173"
const ADMIN_URL = import.meta.env.VITE_ADMIN_URL || "http://localhost:5174"

export function LoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const navigate = useNavigate()
  const { setAuth } = useAuthStore()

  const loginWithCreds = async (targetEmail: string, targetPass: string) => {
    if (isLoading) return
    setIsLoading(true)
    setError("")
    try {
      const { data } = await api.post("/auth/login", { email: targetEmail, password: targetPass })

      if (data.user?.role !== "DRIVER" && data.user?.role !== "ADMIN") {
        throw new Error("Unauthorized. Driver or Admin access credentials required.")
      }

      setAuth(data.token, data.user)
      navigate("/")
    } catch (err: unknown) {
      const maybeAxiosErr = err as { response?: { data?: { message?: string } }; message?: string }
      setError(
        maybeAxiosErr.response?.data?.message ||
          maybeAxiosErr.message ||
          "Failed to authenticate driver"
      )
    } finally {
      setIsLoading(false)
    }
  }

  const fillCredentials = (demoEmail: string) => {
    setEmail(demoEmail)
    setPassword("password123")
    void loginWithCreds(demoEmail, "password123")
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await loginWithCreds(email, password)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background relative overflow-hidden p-4">
      {/* Ambient background glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[350px] bg-primary/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-72 h-72 bg-emerald-600/5 rounded-full blur-[90px] pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
        className="w-full max-w-md relative z-10 space-y-4"
      >
        {/* Portal switcher bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5 font-semibold text-foreground/90">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
            <span>Buzo Driver Cockpit</span>
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            <a
              href={WEB_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-secondary/70"
              target="_blank"
              rel="noreferrer"
            >
              Passenger App <ExternalLink className="w-3 h-3 opacity-75" />
            </a>
            <span aria-hidden="true" className="text-border">•</span>
            <a
              href={ADMIN_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-secondary/70"
              target="_blank"
              rel="noreferrer"
            >
              Admin Portal <ExternalLink className="w-3 h-3 opacity-75" />
            </a>
            <div className="border-l border-border/80 pl-2">
              <ModeToggle />
            </div>
          </div>
        </div>

        <div className="hud-card backdrop-blur-xl p-6 sm:p-8 rounded-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 border border-primary/25 shadow-inner">
              <Navigation className="h-7 w-7 text-primary" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">In-Cab Cockpit</h1>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto leading-relaxed">
              Sign in to operate assigned routes, stream live telemetry, check passenger manifests, and broadcast delays.
            </p>
          </div>

          {/* Quick Demo Autofill Helpers */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => fillCredentials("driver@buzo.com")}
              className="hud-tap-target w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 text-xs font-semibold transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.97] disabled:opacity-50 cursor-pointer"
            >
              <Zap className="w-4 h-4 fill-primary shrink-0" />
              <span>Fill Demo Driver (driver@buzo.com)</span>
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => fillCredentials("admin@buzo.com")}
              className="hud-tap-target w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-secondary/70 hover:bg-secondary text-secondary-foreground border border-border/60 text-xs font-medium transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] disabled:opacity-50 cursor-pointer"
            >
              <span>Use Admin Account (admin@buzo.com)</span>
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="bg-destructive/10 text-destructive p-3 rounded-xl text-xs text-center border border-destructive/25 font-medium"
            >
              {error}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="driver-email"
                  className="block text-xs font-semibold tracking-wide text-muted-foreground"
                >
                  Driver Email
                </label>
                <input
                  id="driver-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="driver@buzo.com"
                  className="w-full min-h-[48px] px-3.5 py-2.5 bg-background/70 text-foreground border border-input rounded-xl shadow-xs text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-[border-color,box-shadow] duration-150"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="driver-password"
                  className="block text-xs font-semibold tracking-wide text-muted-foreground"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="driver-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    placeholder="••••••••"
                    className="w-full min-h-[48px] px-3.5 py-2.5 pr-12 bg-background/70 text-foreground border border-input rounded-xl shadow-xs text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-[border-color,box-shadow] duration-150"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="hud-tap-target w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold text-primary-foreground bg-primary hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary disabled:opacity-50 transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] shadow-md cursor-pointer"
            >
              {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isLoading ? "Authenticating Cockpit..." : "Enter Driver Cockpit"}</span>
            </button>
          </form>
        </div>
      </motion.div>
    </div>
  )
}
