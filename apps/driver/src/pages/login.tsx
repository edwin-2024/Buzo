import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { motion } from "motion/react"
import { ExternalLink, Eye, EyeOff, Loader2, Navigation, ShieldCheck, Zap } from "lucide-react"

import { ADMIN_PORTAL_URL, WEB_PORTAL_URL } from "@/lib/env"
import { EASE_OUT, prefersReducedMotion } from "@/lib/motion"
import { api } from "@/lib/axios"
import { useAuthStore } from "@/stores/auth.store"
import { ModeToggle } from "@/components/mode-toggle"

export function LoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const navigate = useNavigate()
  const setAuth = useAuthStore((s) => s.setAuth)
  const reduced = prefersReducedMotion()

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

  const fillDevCredentials = (demoEmail: string) => {
    setEmail(demoEmail)
    setPassword("password123")
    void loginWithCreds(demoEmail, "password123")
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await loginWithCreds(email, password)
  }

  return (
    <div
      className="min-h-dvh flex items-center justify-center bg-background relative overflow-hidden safe-pt safe-pb safe-px py-6"
      style={{
        backgroundImage:
          "radial-gradient(640px 360px at 50% 18%, hsl(var(--primary) / 0.10), transparent 72%)",
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: reduced ? 0 : 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduced ? 0 : 0.22, ease: EASE_OUT }}
        className="w-full max-w-md relative z-10 space-y-4"
      >
        {/* Portal switcher bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5 font-semibold text-foreground">
            <ShieldCheck className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
            <span>Buzo Driver Cockpit</span>
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <a
              href={WEB_PORTAL_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1 min-h-[36px] px-2 py-1.5 rounded-lg hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              target="_blank"
              rel="noreferrer"
            >
              Passenger <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
            </a>
            <span aria-hidden="true" className="text-border">•</span>
            <a
              href={ADMIN_PORTAL_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1 min-h-[36px] px-2 py-1.5 rounded-lg hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              target="_blank"
              rel="noreferrer"
            >
              Admin <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
            </a>
            <div className="border-l border-border pl-2">
              <ModeToggle />
            </div>
          </div>
        </div>

        <div className="hud-card p-6 sm:p-8 rounded-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/12 border border-primary/25">
              <Navigation className="h-7 w-7 text-primary-ink" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">In-Cab Cockpit</h1>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-xs mx-auto leading-relaxed">
              Sign in to operate assigned routes, stream live telemetry, check passenger manifests,
              and broadcast delays.
            </p>
          </div>

          {/* Dev-only quick demo credential helpers (stripped from production builds) */}
          {import.meta.env.DEV && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => fillDevCredentials("driver@buzo.com")}
                className="hud-tap-target w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary-ink border border-primary/30 text-xs font-semibold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <Zap className="w-4 h-4 fill-current shrink-0" aria-hidden="true" />
                <span>Dev: Demo Driver (driver@buzo.com)</span>
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => fillDevCredentials("admin@buzo.com")}
                className="hud-tap-target w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-secondary-foreground border border-border text-xs font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <span>Dev: Admin Account (admin@buzo.com)</span>
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="bg-destructive/10 text-destructive-ink p-3 rounded-xl text-xs sm:text-sm text-center border border-destructive/30 font-medium"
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
                  className="w-full min-h-[48px] px-3.5 py-2.5 bg-background text-foreground border border-input rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary"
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
                    className="w-full min-h-[48px] px-3.5 py-2.5 pr-14 bg-background text-foreground border border-input rounded-xl text-base focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-11 w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Eye className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="hud-tap-target w-full min-h-[52px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold text-primary-foreground bg-primary hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-ring disabled:opacity-50 shadow-md cursor-pointer"
            >
              {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{isLoading ? "Authenticating Cockpit..." : "Enter Driver Cockpit"}</span>
            </button>
          </form>
        </div>
      </motion.div>
    </div>
  )
}
