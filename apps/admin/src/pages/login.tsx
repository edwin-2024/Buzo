import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import {
  Bus,
  Loader2,
  Eye,
  EyeOff,
  ShieldCheck,
  Zap,
  ExternalLink,
} from "lucide-react"

import { useAuthStore } from "@/stores/auth.store"
import { authApi } from "@/api/auth"
import { DRIVER_PORTAL_URL, WEB_PORTAL_URL } from "@/lib/env"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
})

type LoginFormValues = z.infer<typeof loginSchema>

function getLoginErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string } } })
      .response
    if (resp?.data?.message) return resp.data.message
  }
  return "Invalid credentials. Please try again."
}

export function LoginPage() {
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const login = useAuthStore((state) => state.login)
  const navigate = useNavigate()

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  const fillAdminCredentials = async () => {
    setValue("email", "admin@buzo.com")
    setValue("password", "password123")
    await onSubmit({ email: "admin@buzo.com", password: "password123" })
  }

  const onSubmit = async (data: LoginFormValues) => {
    setIsLoading(true)
    try {
      const response = await authApi.login(data)

      if (response.user.role !== "ADMIN") {
        toast.error("Access denied. Admin privileges required.")
        return
      }

      login(response.user, response.token)
      toast.success("Welcome back to Buzo Control.")
      navigate("/")
    } catch (error) {
      toast.error(getLoginErrorMessage(error))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background relative overflow-hidden p-4">
      <div className="w-full max-w-md relative z-10 space-y-4">
        <div className="flex items-center justify-between px-1 text-xs text-muted-foreground gap-2 flex-wrap">
          <span className="flex items-center gap-1.5 font-semibold text-foreground">
            <ShieldCheck className="w-3.5 h-3.5 text-primary-ink" /> Buzo Control
          </span>
          <div className="flex items-center gap-2">
            <a
              href={WEB_PORTAL_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1"
              target="_blank"
              rel="noreferrer"
            >
              Passenger App <ExternalLink className="w-3 h-3" />
            </a>
            <span aria-hidden="true">•</span>
            <a
              href={DRIVER_PORTAL_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1"
              target="_blank"
              rel="noreferrer"
            >
              Driver Cockpit <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <Card className="card-linear shadow-xl">
          <CardHeader className="space-y-2 text-center pb-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 border border-primary/25">
              <Bus className="h-6 w-6 text-primary-ink" />
            </div>
            <CardTitle className="text-xl font-bold tracking-tight text-foreground">
              Sign in to Buzo Control
            </CardTitle>
            <CardDescription className="text-xs">
              Administrative access to manage corridors, dispatch coaches, and audit revenue.
            </CardDescription>
          </CardHeader>

          {import.meta.env.DEV && (
            <div className="px-6 pb-2">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void fillAdminCredentials()}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-primary/10 hover:bg-primary/15 text-primary-ink border border-primary/25 text-xs font-semibold btn-tactile cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Zap className="w-3.5 h-3.5" />
                Fill Demo Admin Credentials (dev only)
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)}>
            <CardContent className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label
                  htmlFor="email"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Admin Email
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  disabled={isLoading}
                  placeholder="admin@buzo.com"
                  {...register("email")}
                  className={
                    errors.email
                      ? "border-destructive focus-visible:ring-destructive"
                      : ""
                  }
                />
                {errors.email && (
                  <p className="text-xs text-destructive-ink font-medium">
                    {errors.email.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="password"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Password
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    disabled={isLoading}
                    placeholder="••••••••"
                    {...register("password")}
                    className={`pr-10 ${errors.password ? "border-destructive focus-visible:ring-destructive" : ""}`}
                  />
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs text-destructive-ink font-medium">
                    {errors.password.message}
                  </p>
                )}
              </div>
            </CardContent>

            <CardFooter className="pt-2">
              <Button
                className="w-full font-semibold"
                type="submit"
                disabled={isLoading}
              >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Enter Command Center
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    </div>
  )
}
