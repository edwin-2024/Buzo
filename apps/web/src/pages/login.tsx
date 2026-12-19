import { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import axios from "axios"
import { motion } from "motion/react"
import { Bus, Eye, EyeOff, Loader2, Shield, Sparkles, Truck, User } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/axios"
import { ADMIN_PORTAL_URL, DRIVER_PORTAL_URL, getSafeRedirect } from "@/lib/env"
import { EASE_OUT } from "@/lib/motion"
import { useAuthStore } from "@/stores/auth.store"

export function LoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { login } = useAuthStore()

  const rawRedirect = searchParams.get("redirect")
  const redirectTarget = getSafeRedirect(rawRedirect) || "/"
  const registerHref = rawRedirect
    ? `/register?redirect=${encodeURIComponent(redirectTarget)}`
    : "/register"

  const loginWithCreds = async (eEmail: string, ePass: string) => {
    setLoading(true)
    try {
      const { data } = await api.post("/auth/login", { email: eEmail, password: ePass })
      login(data.user, data.token)
      toast.success(`Welcome back, ${data.user.name}`)
      if (data.user.role === "ADMIN") {
        window.location.href = ADMIN_PORTAL_URL
      } else if (data.user.role === "DRIVER") {
        window.location.href = DRIVER_PORTAL_URL
      } else {
        navigate(redirectTarget, { replace: true })
      }
    } catch (error) {
      const msg = axios.isAxiosError(error)
        ? (error.response?.data as { message?: string } | undefined)?.message
        : undefined
      toast.error(msg || "Failed to log in")
    } finally {
      setLoading(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    await loginWithCreds(email, password)
  }

  const fillDemo = (role: "PASSENGER" | "DRIVER" | "ADMIN") => {
    if (role === "PASSENGER") {
      if (!import.meta.env.DEV) return
      setEmail("passenger@buzo.com")
      setPassword("password123")
      void loginWithCreds("passenger@buzo.com", "password123")
    } else if (role === "DRIVER") {
      window.location.href = `${DRIVER_PORTAL_URL}/login`
    } else {
      window.location.href = `${ADMIN_PORTAL_URL}/login`
    }
  }

  return (
    <div className="flex min-h-[calc(100dvh-60px-120px)] items-center justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, transform: "translateY(8px)" }}
        animate={{ opacity: 1, transform: "translateY(0px)" }}
        transition={{ duration: 0.2, ease: EASE_OUT }}
        className="w-full max-w-md"
      >
        <Card className="card-luxe overflow-hidden rounded-2xl">
          <CardHeader className="space-y-2 border-b border-border bg-secondary/40 pb-5 text-center">
            <div className="mx-auto mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Bus className="h-5 w-5" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
              Sign in to Buzo
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Manage your bookings, boarding passes, and live tracking.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 pt-6">
            {import.meta.env.DEV && (
              <div className="space-y-2.5 rounded-xl border border-border bg-secondary/50 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Sparkles className="h-3.5 w-3.5 text-primary-ink" />
                    Demo accounts
                  </span>
                  <span className="text-muted-foreground">Dev only</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => fillDemo("PASSENGER")}
                    disabled={loading}
                    className="btn-tactile flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-2 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-accent hover:text-accent-foreground disabled:opacity-50 cursor-pointer"
                  >
                    <User className="h-3.5 w-3.5 text-primary-ink" />
                    Passenger
                  </button>
                  <button
                    type="button"
                    onClick={() => fillDemo("DRIVER")}
                    disabled={loading}
                    className="btn-tactile flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-2 text-xs font-semibold text-foreground hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-success disabled:opacity-50 cursor-pointer"
                  >
                    <Truck className="h-3.5 w-3.5 text-success" />
                    Driver
                  </button>
                  <button
                    type="button"
                    onClick={() => fillDemo("ADMIN")}
                    disabled={loading}
                    className="btn-tactile flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-2 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-accent hover:text-accent-foreground disabled:opacity-50 cursor-pointer"
                  >
                    <Shield className="h-3.5 w-3.5 text-primary-ink" />
                    Admin
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-medium text-foreground">
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="passenger@buzo.com"
                  className="h-11 rounded-xl bg-background"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password" className="text-xs font-medium text-foreground">
                  Password
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="h-11 rounded-xl bg-background pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <Button
                type="submit"
                className="h-11 w-full rounded-xl text-sm font-semibold"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Log in"
                )}
              </Button>
            </form>
          </CardContent>

          <CardFooter className="flex justify-center border-t border-border bg-secondary/30 p-4 text-xs text-muted-foreground">
            Don&apos;t have an account?{" "}
            <Link
              to={registerHref}
              className="ml-1 font-semibold text-primary-ink hover:underline"
            >
              Sign up
            </Link>
          </CardFooter>
        </Card>
      </motion.div>
    </div>
  )
}
