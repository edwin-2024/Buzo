import { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import axios from "axios"
import { motion } from "motion/react"
import { Bus, Eye, EyeOff, Loader2, Lock, Mail, Sparkles, User } from "lucide-react"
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

export function RegisterPage() {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { login } = useAuthStore()

  const rawRedirect = searchParams.get("redirect")
  const redirectTarget = getSafeRedirect(rawRedirect) || "/"
  const loginHref = rawRedirect
    ? `/login?redirect=${encodeURIComponent(redirectTarget)}`
    : "/login"

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const { data } = await api.post("/auth/signup", { name, email, password })
      login(data.user, data.token)
      toast.success("Account created. Welcome to Buzo.")
      if (data.user?.role === "ADMIN") {
        window.location.href = ADMIN_PORTAL_URL
      } else if (data.user?.role === "DRIVER") {
        window.location.href = DRIVER_PORTAL_URL
      } else {
        navigate(redirectTarget, { replace: true })
      }
    } catch (error) {
      const msg = axios.isAxiosError(error)
        ? (error.response?.data as { message?: string } | undefined)?.message
        : undefined
      toast.error(msg || "Failed to create account")
    } finally {
      setLoading(false)
    }
  }

  const fillTestUser = () => {
    if (!import.meta.env.DEV) return
    const randomSuffix = Math.floor(Math.random() * 900) + 100
    setName(`Traveler ${randomSuffix}`)
    setEmail(`passenger${randomSuffix}@buzo.com`)
    setPassword("password123")
    toast.info("Sample traveler details filled")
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
              Create your account
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Join Buzo for reserved seating and live coach tracking.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 pt-6">
            {import.meta.env.DEV && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={fillTestUser}
                  className="btn-tactile flex items-center gap-1.5 text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Fill sample traveler
                </button>
              </div>
            )}

            <form onSubmit={handleRegister} className="space-y-4">
              <div className="space-y-1.5">
                <Label
                  htmlFor="name"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <User className="h-3.5 w-3.5 text-primary-ink" />
                  Full name
                </Label>
                <Input
                  id="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Eleanor Vance"
                  className="h-11 rounded-xl bg-background"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="email"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <Mail className="h-3.5 w-3.5 text-primary-ink" />
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="eleanor@buzo.com"
                  className="h-11 rounded-xl bg-background"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="password"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <Lock className="h-3.5 w-3.5 text-primary-ink" />
                  Password
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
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
                    Creating account...
                  </>
                ) : (
                  "Create account"
                )}
              </Button>
            </form>
          </CardContent>

          <CardFooter className="flex justify-center border-t border-border bg-secondary/30 p-4 text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link
              to={loginHref}
              className="ml-1 font-semibold text-primary-ink hover:underline"
            >
              Log in
            </Link>
          </CardFooter>
        </Card>
      </motion.div>
    </div>
  )
}
