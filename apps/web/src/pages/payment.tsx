import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import axios from "axios"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import {
  AlertCircle,
  Armchair,
  ArrowLeft,
  Bus,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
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
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/axios"
import { EASE_OUT, TAB_SPRING, prefersReducedMotion } from "@/lib/motion"
import type { Trip, TripSeat } from "@/lib/routes"
import {
  PLATFORM_GST_FEE_PER_SEAT,
  calculateCheckoutPriceBreakdown,
  resolveSeatPricing,
} from "@/lib/seat-pricing"
import { useAuthStore } from "@/stores/auth.store"
import { cn } from "@/lib/utils"

interface BookingRecord {
  id: string
  tripId: string
  paymentStatus: "PENDING" | "PAID" | "FAILED" | "REFUNDED"
  createdAt?: string
  seat?: TripSeat | null
  trip?: Trip | null
}

const HOLD_DURATION_SECONDS = 10 * 60

function formatCardNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 16)
  return digits.replace(/(.{4})/g, "$1 ").trim()
}

function formatExpiry(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 4)
  if (digits.length <= 2) return digits
  return `${digits.slice(0, 2)}/${digits.slice(2)}`
}

export function PaymentPage() {
  const [searchParams] = useSearchParams()
  const tripId = searchParams.get("tripId")
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuthStore()
  const reduceMotion = prefersReducedMotion()

  const [paymentMethod, setPaymentMethod] = useState<"CARD" | "UPI">("CARD")
  const [isProcessing, setIsProcessing] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)

  // No hardcoded fake card/CVV/UPI prefill — user enters details or clicks "Fill demo card"
  const [cardName, setCardName] = useState(user?.name || "")
  const [cardNumber, setCardNumber] = useState("")
  const [expiry, setExpiry] = useState("")
  const [cvv, setCvv] = useState("")
  const [isCvvFocused, setIsCvvFocused] = useState(false)
  const [upiId, setUpiId] = useState("")
  const hasEditedCardNameRef = useRef(false)

  // Sync cardName cleanly when auth state hydrates
  useEffect(() => {
    if (user?.name && !hasEditedCardNameRef.current) {
      setCardName((prev) => prev || user.name)
    }
  }, [user?.name])

  const {
    data: myBookings,
    isLoading,
    isError,
    refetch,
  } = useQuery<BookingRecord[]>({
    queryKey: ["my-bookings"],
    queryFn: async () => {
      const { data } = await api.get("/bookings/me")
      return data
    },
    enabled: !!user,
  })

  const pendingTripBookings = useMemo(() => {
    if (!Array.isArray(myBookings) || !tripId) return []
    return myBookings
      .filter((b) => b.tripId === tripId && b.paymentStatus === "PENDING")
      .sort(
        (a, b) =>
          new Date(a.createdAt || 0).getTime() -
          new Date(b.createdAt || 0).getTime()
      )
  }, [myBookings, tripId])

  const paidTripBookings = useMemo(() => {
    if (!Array.isArray(myBookings) || !tripId) return []
    return myBookings.filter(
      (b) => b.tripId === tripId && b.paymentStatus === "PAID"
    )
  }, [myBookings, tripId])

  const firstBooking = pendingTripBookings[0]
  const firstBookingId = firstBooking?.id ?? null
  const firstBookingCreatedAt = firstBooking?.createdAt ?? null
  const parsedCreatedMs = firstBookingCreatedAt
    ? new Date(firstBookingCreatedAt).getTime()
    : NaN
  const serverExpiresAtMs = Number.isFinite(parsedCreatedMs)
    ? parsedCreatedMs + HOLD_DURATION_SECONDS * 1000
    : null

  const fallbackExpiryRef = useRef<{
    bookingId: string
    expiresAtMs: number
  } | null>(null)
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(() =>
    serverExpiresAtMs !== null
      ? Math.max(0, Math.floor((serverExpiresAtMs - Date.now()) / 1000))
      : HOLD_DURATION_SECONDS
  )
  const hasInvalidatedExpiryRef = useRef<string | null>(null)

  useEffect(() => {
    if (!firstBookingId) return

    let targetExpiresAtMs = serverExpiresAtMs
    if (targetExpiresAtMs === null) {
      if (fallbackExpiryRef.current?.bookingId !== firstBookingId) {
        fallbackExpiryRef.current = {
          bookingId: firstBookingId,
          expiresAtMs: Date.now() + HOLD_DURATION_SECONDS * 1000,
        }
      }
      targetExpiresAtMs = fallbackExpiryRef.current.expiresAtMs
    }
    const expiresAtMs = targetExpiresAtMs

    const updateTimer = () => {
      const remaining = Math.max(
        0,
        Math.floor((expiresAtMs - Date.now()) / 1000)
      )
      setTimeLeftSeconds(remaining)
      if (
        remaining <= 0 &&
        hasInvalidatedExpiryRef.current !== firstBookingId
      ) {
        hasInvalidatedExpiryRef.current = firstBookingId
        queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
        queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      }
    }

    updateTimer()
    const interval = setInterval(updateTimer, 1000)
    return () => clearInterval(interval)
  }, [firstBookingId, serverExpiresAtMs, tripId, queryClient])

  const isExpired = firstBookingId ? timeLeftSeconds <= 0 : false
  const minutes = Math.floor(timeLeftSeconds / 60)
  const seconds = timeLeftSeconds % 60
  const formattedCountdown = `${String(minutes).padStart(2, "0")}:${String(
    seconds
  ).padStart(2, "0")}`
  const percentRemaining = Math.max(
    0,
    Math.min(100, Math.round((timeLeftSeconds / HOLD_DURATION_SECONDS) * 100))
  )

  const handleCancelReservation = async () => {
    if (!tripId || isCancelling) return
    setIsCancelling(true)
    try {
      await api.post("/bookings/cancel-pending", { tripId })
      queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
      queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      toast.success("Reservation cancelled. Seats released.")
      navigate(`/booking/${tripId}`)
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined
      toast.error(msg || "Failed to cancel reservation")
    } finally {
      setIsCancelling(false)
    }
  }

  if (!tripId) {
    return (
      <div className="container mx-auto max-w-md px-4 py-24 text-center">
        <AlertCircle className="mx-auto mb-4 h-11 w-11 text-destructive-ink" />
        <h2 className="mb-2 text-2xl font-bold">Invalid payment session</h2>
        <p className="mb-6 text-sm text-muted-foreground">
          No trip ID was provided for checkout.
        </p>
        <Button onClick={() => navigate("/")} className="rounded-xl">
          Return home
        </Button>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-24 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold">Sign in to complete payment</h2>
        <p className="text-sm text-muted-foreground">
          Log in to verify your active seat hold and finalize your booking.
        </p>
        <Button
          onClick={() =>
            navigate(
              `/login?redirect=${encodeURIComponent(
                `/payment?tripId=${tripId}`
              )}`
            )
          }
          className="rounded-xl font-semibold"
        >
          Log in to continue
        </Button>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-lg px-4 py-12">
        <Skeleton className="h-[520px] w-full rounded-2xl" />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-24 text-center">
        <AlertCircle className="mx-auto h-11 w-11 text-destructive-ink" />
        <h2 className="text-2xl font-bold">Unable to load hold details</h2>
        <p className="text-sm text-muted-foreground">
          We couldn&apos;t verify your pending reservations right now.
        </p>
        <div className="flex justify-center gap-3">
          <Button onClick={() => void refetch()} className="gap-2 rounded-xl">
            <RotateCcw className="h-4 w-4" />
            Retry
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/my-bookings")}
            className="rounded-xl"
          >
            My bookings
          </Button>
        </div>
      </div>
    )
  }

  if (pendingTripBookings.length === 0 && paidTripBookings.length > 0) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-24 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/12 text-success">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold">Booking already confirmed</h2>
        <p className="text-sm text-muted-foreground">
          Payment for this trip is complete. View your boarding pass and invoice
          in My bookings.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button
            onClick={() => navigate("/my-bookings")}
            className="rounded-xl font-semibold"
          >
            View my bookings
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate(`/track?tripId=${tripId}`)}
            className="rounded-xl font-semibold"
          >
            Live radar
          </Button>
        </div>
      </div>
    )
  }

  if (pendingTripBookings.length === 0) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-24 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
          <Armchair className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold">No active seat hold</h2>
        <p className="text-sm text-muted-foreground">
          You don&apos;t have a pending reservation for this trip, or your
          10-minute checkout hold has expired.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button
            onClick={() => navigate(`/booking/${tripId}`)}
            className="rounded-xl font-semibold"
          >
            Select seats
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/my-bookings")}
            className="rounded-xl font-semibold"
          >
            My bookings
          </Button>
        </div>
      </div>
    )
  }

  const bookingBreakdown = pendingTripBookings.map((b) => {
    const pricing = resolveSeatPricing(b.seat, b.seat?.seatNumber || 1)
    return {
      bookingId: b.id,
      seatNumber: b.seat?.seatNumber,
      tierName: pricing.name,
      price: pricing.price,
    }
  })

  const priceBreakdown = calculateCheckoutPriceBreakdown(
    bookingBreakdown.map((item) => item.price)
  )

  const routeName =
    pendingTripBookings[0]?.trip?.route?.name || "Express bus journey"
  const busNumber = pendingTripBookings[0]?.trip?.bus?.number || "Coach"

  const handlePayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isProcessing || isCancelling) return

    if (isExpired) {
      toast.error(
        "Your reservation hold has expired. Please select your seats again."
      )
      navigate(`/booking/${tripId}`)
      return
    }

    if (paymentMethod === "CARD") {
      if (cardName.trim().length < 2) {
        toast.error("Please enter the cardholder name")
        return
      }
      const digitsOnly = cardNumber.replace(/\D/g, "")
      if (digitsOnly.length < 12) {
        toast.error("Please enter a valid card number")
        return
      }
      if (!/^\d{2}\/\d{2}$/.test(expiry)) {
        toast.error("Please enter expiry in MM/YY format")
        return
      }
      if (cvv.trim().length < 3) {
        toast.error("Please enter a valid CVV")
        return
      }
    } else if (!/^[\w.-]+@[\w.-]+$/.test(upiId.trim())) {
      toast.error("Please enter a valid UPI ID (e.g. name@okaxis)")
      return
    }

    setIsProcessing(true)

    try {
      const { data } = await api.post("/payments/create-checkout-session", {
        tripId,
      })

      if (data.success) {
        queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
        queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
        toast.success("Payment successful. Your seats are confirmed.")
        navigate(data.url || "/my-bookings")
      } else {
        toast.error(data.message || "Unable to complete payment.")
        setIsProcessing(false)
      }
    } catch (error) {
      const msg = axios.isAxiosError(error)
        ? (error.response?.data as { message?: string } | undefined)?.message
        : undefined
      const fallbackMsg =
        msg || "Payment authorization failed. Please try again."
      toast.error(fallbackMsg)
      if (fallbackMsg.toLowerCase().includes("expired")) {
        queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
        navigate(`/booking/${tripId}`)
      }
      setIsProcessing(false)
    }
  }

  const ringRadius = 14
  const ringCircumference = 2 * Math.PI * ringRadius
  const ringOffset =
    ringCircumference * (1 - Math.max(0, Math.min(1, percentRemaining / 100)))

  return (
    <div className="container mx-auto max-w-lg px-4 py-8 sm:py-10">
      <Card className="card-luxe overflow-hidden rounded-2xl shadow-lg">
        <CardHeader className="space-y-2 border-b border-border bg-secondary/35 pb-5 text-center">
          <div className="mx-auto mb-1 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/12 text-primary-ink">
            <CreditCard className="h-5 w-5" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">
            Complete payment
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            Finish checkout before your seat hold expires.
          </CardDescription>

          {firstBooking && (
            <div className="pt-2">
              {isExpired ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-destructive/35 bg-destructive/10 p-3 text-xs font-semibold text-destructive-ink">
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>
                    Reservation expired. Your seats have been released.
                  </span>
                </div>
              ) : (
                <div
                  className={cn(
                    "rounded-xl border p-3.5 transition-colors duration-200",
                    timeLeftSeconds < 120
                      ? "border-destructive/35 bg-destructive/10 text-destructive-ink"
                      : "border-amber-500/30 bg-amber-500/10 text-warning"
                  )}
                >
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                    <span className="flex items-center gap-2">
                      <svg
                        width="32"
                        height="32"
                        viewBox="0 0 36 36"
                        className="-rotate-90 shrink-0"
                        aria-hidden="true"
                      >
                        <circle
                          cx="18"
                          cy="18"
                          r={ringRadius}
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity="0.2"
                          strokeWidth="3"
                        />
                        <circle
                          cx="18"
                          cy="18"
                          r={ringRadius}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringOffset}
                          className="transition-[stroke-dashoffset] duration-200 ease-out"
                        />
                      </svg>
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        Seat hold active
                      </span>
                    </span>
                    <span className="font-mono text-base font-bold tabular-nums tracking-wider">
                      {formattedCountdown}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-background/70">
                    <div
                      className={cn(
                        "h-full w-full origin-left rounded-full transition-transform duration-200 ease-out",
                        timeLeftSeconds < 120 ? "bg-destructive" : "bg-amber-500"
                      )}
                      style={{ transform: `scaleX(${percentRemaining / 100})` }}
                    />
                  </div>
                  <p className="mt-1.5 text-left text-xs text-muted-foreground tabular-nums">
                    Locked for your session. {minutes}m {seconds}s remaining.
                  </p>
                </div>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-5 pt-5">
          {/* Payment Method Switcher */}
          <LayoutGroup id="payment-method-group">
            <div
              role="tablist"
              aria-label="Payment method"
              className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-secondary/70 p-1"
            >
              {[
                { id: "CARD" as const, label: "Card", icon: CreditCard },
                { id: "UPI" as const, label: "UPI instant", icon: Smartphone },
              ].map((tab) => {
                const Icon = tab.icon
                const isActive = paymentMethod === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setPaymentMethod(tab.id)}
                    className={cn(
                      "btn-tactile relative flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer",
                      isActive
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="payment-method-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-lg border border-border bg-card shadow-2xs"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5 text-primary-ink" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          {/* Visual Preview */}
          <AnimatePresence mode="wait" initial={false}>
            {paymentMethod === "CARD" ? (
              <motion.div
                key="visual-card"
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.97)" }
                }
                animate={{ opacity: 1, transform: "scale(1)" }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.97)" }
                }
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="space-y-2"
              >
                <div className="relative h-46 w-full [perspective:1000px]">
                  <motion.div
                    animate={
                      reduceMotion
                        ? { rotateY: 0 }
                        : { rotateY: isCvvFocused ? 180 : 0 }
                    }
                    transition={{ duration: 0.24, ease: EASE_OUT }}
                    className="relative h-full w-full [transform-style:preserve-3d]"
                  >
                    {/* Front Face */}
                    <div
                      className={cn(
                        "absolute inset-0 flex flex-col justify-between overflow-hidden rounded-xl border border-slate-700/60 bg-slate-900 p-5 text-white shadow-md [backface-visibility:hidden]",
                        reduceMotion && isCvvFocused && "hidden"
                      )}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/10">
                            <Bus className="h-4 w-4 text-blue-300" />
                          </div>
                          <div>
                            <span className="block text-sm font-bold tracking-tight">
                              Buzo
                            </span>
                            <span className="block font-mono text-xs text-slate-300">
                              Transit pay
                            </span>
                          </div>
                        </div>
                        <span className="font-mono text-xs text-slate-300">
                          NFC
                        </span>
                      </div>

                      <div className="my-1 h-6 w-9 rounded border border-amber-300/60 bg-amber-300/80" />

                      <div className="truncate font-mono text-lg font-semibold tabular-nums tracking-widest text-slate-100">
                        {cardNumber || "•••• •••• •••• ••••"}
                      </div>

                      <div className="flex items-end justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="block text-xs text-slate-400">
                            Cardholder
                          </span>
                          <span className="block truncate font-semibold uppercase tracking-wide">
                            {cardName || "Your name"}
                          </span>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="block text-xs text-slate-400">
                            Expires
                          </span>
                          <span className="font-mono font-semibold tabular-nums">
                            {expiry || "MM/YY"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Back Face */}
                    <div
                      className={cn(
                        "absolute inset-0 flex flex-col justify-between overflow-hidden rounded-xl border border-slate-700/60 bg-slate-800 py-5 text-white shadow-md [backface-visibility:hidden] [transform:rotateY(180deg)]",
                        reduceMotion && !isCvvFocused && "hidden"
                      )}
                    >
                      <div className="mt-1 h-9 w-full bg-black/80" />
                      <div className="space-y-1.5 px-5">
                        <div className="text-right text-xs text-slate-300">
                          Security code (CVV)
                        </div>
                        <div className="flex h-10 items-center justify-between rounded-lg bg-white px-3 font-mono text-slate-900">
                          <span className="text-xs italic text-slate-500">
                            Signature
                          </span>
                          <span className="font-bold tabular-nums tracking-widest">
                            {cvv || "•••"}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between px-5 text-xs text-slate-300">
                        <span className="font-mono">Buzo secure pay</span>
                        <span className="flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                          TLS encrypted
                        </span>
                      </div>
                    </div>
                  </motion.div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      hasEditedCardNameRef.current = true
                      setCardName(user?.name || "Alex Mercer")
                      setCardNumber("4532 8901 2345 8920")
                      setExpiry("08/29")
                      setCvv("420")
                      toast.info("Demo card details filled")
                    }}
                    className="btn-tactile text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                  >
                    Fill demo card
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="visual-upi"
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.97)" }
                }
                animate={{ opacity: 1, transform: "scale(1)" }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.97)" }
                }
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="space-y-3 rounded-xl border border-border bg-secondary/40 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary-ink">
                      <Smartphone className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        UPI instant collect
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Zero-surcharge test authorization
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/10 text-xs font-medium text-success"
                  >
                    Instant
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted-foreground mr-1">
                    Demo handles:
                  </span>
                  {["passenger@okaxis", "traveler@ybl", "buzo@upi"].map(
                    (handle) => (
                      <button
                        key={handle}
                        type="button"
                        onClick={() => setUpiId(handle)}
                        className={cn(
                          "btn-tactile rounded-lg border px-2.5 py-1 font-mono text-xs cursor-pointer",
                          upiId === handle
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-foreground hover:bg-secondary"
                        )}
                      >
                        {handle}
                      </button>
                    )
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Fare Summary */}
          <div className="space-y-3 rounded-xl border border-border bg-secondary/35 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs text-muted-foreground">Route</span>
                <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm font-bold text-foreground">
                  <Bus className="h-3.5 w-3.5 shrink-0 text-primary-ink" />
                  <span className="truncate">{routeName}</span>
                </p>
              </div>
              <Badge
                variant="outline"
                className="shrink-0 border-primary/25 bg-primary/10 font-mono text-xs text-primary-ink"
              >
                {busNumber}
              </Badge>
            </div>

            <div className="space-y-1.5 border-t border-border pt-2.5">
              <span className="text-xs text-muted-foreground">
                Reserved seats ({bookingBreakdown.length})
              </span>
              {bookingBreakdown.map((item) => (
                <div
                  key={item.bookingId}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                    <Armchair className="h-3.5 w-3.5 shrink-0 text-primary-ink" />
                    <span className="shrink-0 font-mono tabular-nums">
                      Seat {item.seatNumber}
                    </span>
                    <span className="truncate text-muted-foreground">
                      ({item.tierName})
                    </span>
                  </span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums">
                    ₹{item.price}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-border pt-2.5 text-xs">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Seat subtotal</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  ₹{priceBreakdown.seatSubtotal}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-muted-foreground">
                <span>
                  Platform &amp; GST (₹{PLATFORM_GST_FEE_PER_SEAT} ×{" "}
                  {bookingBreakdown.length})
                </span>
                <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
                  ₹{priceBreakdown.platformAndGstFee}
                </span>
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 border-t border-border pt-3">
              <div>
                <p className="text-xs text-muted-foreground">Total payable</p>
                <p className="font-mono text-2xl font-extrabold tabular-nums text-primary-ink">
                  ₹{priceBreakdown.totalPayable}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-success">
                <ShieldCheck className="h-3.5 w-3.5" />
                Encrypted
              </div>
            </div>
          </div>

          {!isExpired ? (
            <form
              id="payment-form"
              onSubmit={handlePayment}
              className="space-y-4"
            >
              {paymentMethod === "CARD" ? (
                <div className="space-y-3.5">
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="name"
                      className="text-xs font-medium text-foreground"
                    >
                      Cardholder name
                    </Label>
                    <Input
                      id="name"
                      value={cardName}
                      onChange={(e) => {
                        hasEditedCardNameRef.current = true
                        setCardName(e.target.value)
                      }}
                      placeholder="Full name on card"
                      className="h-11 rounded-xl bg-background"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="card"
                      className="text-xs font-medium text-foreground"
                    >
                      Card number
                    </Label>
                    <Input
                      id="card"
                      value={cardNumber}
                      onChange={(e) =>
                        setCardNumber(formatCardNumber(e.target.value))
                      }
                      placeholder="4532 8901 2345 8920"
                      maxLength={19}
                      inputMode="numeric"
                      className="h-11 rounded-xl bg-background font-mono tabular-nums"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="expiry"
                        className="text-xs font-medium text-foreground"
                      >
                        Expiry
                      </Label>
                      <Input
                        id="expiry"
                        value={expiry}
                        onChange={(e) =>
                          setExpiry(formatExpiry(e.target.value))
                        }
                        placeholder="MM/YY"
                        maxLength={5}
                        inputMode="numeric"
                        className="h-11 rounded-xl bg-background font-mono tabular-nums"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="cvv"
                        className="text-xs font-medium text-foreground"
                      >
                        CVV
                      </Label>
                      <Input
                        id="cvv"
                        type="password"
                        value={cvv}
                        onFocus={() => setIsCvvFocused(true)}
                        onBlur={() => setIsCvvFocused(false)}
                        onChange={(e) =>
                          setCvv(e.target.value.replace(/\D/g, "").slice(0, 4))
                        }
                        placeholder="•••"
                        maxLength={4}
                        inputMode="numeric"
                        className="h-11 rounded-xl bg-background font-mono tabular-nums"
                        required
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label
                    htmlFor="upi"
                    className="text-xs font-medium text-foreground"
                  >
                    UPI ID / VPA
                  </Label>
                  <Input
                    id="upi"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="yourname@okaxis"
                    className="h-11 rounded-xl bg-background font-mono"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Instant test authorization — no real debit occurs.
                  </p>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-3 py-4 text-center">
              <p className="text-sm text-muted-foreground">
                Your reservation has expired. Select new seats to continue.
              </p>
              <Button
                onClick={() => navigate(`/booking/${tripId}`)}
                className="w-full rounded-xl"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Select new seats
              </Button>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex flex-col space-y-2.5 border-t border-border bg-secondary/20 p-5">
          {!isExpired ? (
            <>
              <Button
                form="payment-form"
                type="submit"
                className="h-11 w-full gap-2 rounded-xl font-mono text-sm font-semibold tabular-nums"
                disabled={isProcessing || isCancelling}
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Authorizing payment...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Pay ₹{priceBreakdown.totalPayable} &amp; confirm
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCancelReservation}
                disabled={isCancelling || isProcessing}
                className="w-full text-xs text-muted-foreground hover:text-destructive-ink"
              >
                {isCancelling
                  ? "Cancelling..."
                  : "Cancel & release reserved seats"}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(`/booking/${tripId}`)}
              className="h-11 w-full rounded-xl"
            >
              Back to seat selection
            </Button>
          )}
        </CardFooter>
      </Card>
    </div>
  )
}
