import { useState, useEffect, useMemo, useRef } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import {
  CreditCard,
  CheckCircle2,
  ShieldCheck,
  Bus,
  Armchair,
  AlertCircle,
  Loader2,
  Clock,
  XCircle,
  ArrowLeft,
  Smartphone,
  RotateCcw,
  Lock,
} from "lucide-react"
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
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/axios"
import {
  resolveSeatPricing,
  calculateCheckoutPriceBreakdown,
  PLATFORM_GST_FEE_PER_SEAT,
} from "@/lib/seat-pricing"
import { useAuthStore } from "@/stores/auth.store"

const HOLD_DURATION_SECONDS = 10 * 60 // 10 minutes
const EASE_OUT = [0.23, 1, 0.32, 1] as const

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
  const prefersReducedMotion = useReducedMotion()

  const [paymentMethod, setPaymentMethod] = useState<"CARD" | "UPI">("CARD")
  const [isProcessing, setIsProcessing] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [cardName, setCardName] = useState(user?.name || "")
  const [cardNumber, setCardNumber] = useState("4532 8901 2345 8920")
  const [expiry, setExpiry] = useState("12/28")
  const [cvv, setCvv] = useState("789")
  const [isCvvFocused, setIsCvvFocused] = useState(false)
  const [upiId, setUpiId] = useState("passenger@okaxis")

  const {
    data: myBookings,
    isLoading,
    isError,
    refetch,
  } = useQuery({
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
      .filter((b: any) => b.tripId === tripId && b.paymentStatus === "PENDING")
      .sort(
        (a: any, b: any) =>
          new Date(a.createdAt || 0).getTime() -
          new Date(b.createdAt || 0).getTime()
      )
  }, [myBookings, tripId])

  const paidTripBookings = useMemo(() => {
    if (!Array.isArray(myBookings) || !tripId) return []
    return myBookings.filter(
      (b: any) => b.tripId === tripId && b.paymentStatus === "PAID"
    )
  }, [myBookings, tripId])

  const firstBooking = pendingTripBookings[0]
  const parsedCreatedMs = firstBooking?.createdAt
    ? new Date(firstBooking.createdAt).getTime()
    : NaN
  const expiresAtMs = Number.isFinite(parsedCreatedMs)
    ? parsedCreatedMs + HOLD_DURATION_SECONDS * 1000
    : Date.now() + HOLD_DURATION_SECONDS * 1000

  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(() =>
    Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000))
  )
  const hasInvalidatedExpiryRef = useRef<string | null>(null)

  useEffect(() => {
    if (!firstBooking) return

    const updateTimer = () => {
      const remaining = Math.max(
        0,
        Math.floor((expiresAtMs - Date.now()) / 1000)
      )
      setTimeLeftSeconds(remaining)
      if (
        remaining <= 0 &&
        hasInvalidatedExpiryRef.current !== firstBooking.id
      ) {
        hasInvalidatedExpiryRef.current = firstBooking.id
        queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
        queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      }
    }

    updateTimer()
    const interval = setInterval(updateTimer, 1000)
    return () => clearInterval(interval)
  }, [firstBooking, expiresAtMs, tripId, queryClient])

  const isExpired = firstBooking ? timeLeftSeconds <= 0 : false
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
    } catch (err: any) {
      console.error("Failed to cancel reservation", err)
      const msg =
        err?.response?.data?.message || "Failed to cancel reservation"
      toast.error(msg)
    } finally {
      setIsCancelling(false)
    }
  }

  if (!tripId) {
    return (
      <div className="container py-24 text-center max-w-md mx-auto px-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
        <h2 className="text-2xl font-bold mb-2">Invalid Payment Session</h2>
        <p className="text-muted-foreground mb-8">
          No trip ID was provided for checkout.
        </p>
        <Button onClick={() => navigate("/")} className="rounded-xl">
          Return Home
        </Button>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="container max-w-md mx-auto py-24 px-4 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-2xl font-bold">Sign In to Complete Payment</h2>
        <p className="text-muted-foreground text-sm">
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
          Log In to Continue
        </Button>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="container max-w-lg mx-auto py-12 px-4">
        <Skeleton className="h-[520px] w-full rounded-3xl" />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="container max-w-md mx-auto py-24 px-4 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-2xl font-bold">Unable to Load Hold Details</h2>
        <p className="text-muted-foreground text-sm">
          We couldn&apos;t verify your pending reservations right now.
        </p>
        <div className="flex justify-center gap-3">
          <Button onClick={() => refetch()} className="rounded-xl gap-2">
            <RotateCcw className="w-4 h-4" /> Retry
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/my-bookings")}
            className="rounded-xl"
          >
            My Bookings
          </Button>
        </div>
      </div>
    )
  }

  if (pendingTripBookings.length === 0 && paidTripBookings.length > 0) {
    return (
      <div className="container max-w-md mx-auto py-24 px-4 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold">Booking Already Confirmed</h2>
        <p className="text-muted-foreground text-sm">
          Payment for this trip has already been completed. You can view your
          digital ticket and download invoices from My Bookings.
        </p>
        <div className="pt-2 flex flex-wrap justify-center gap-3">
          <Button
            onClick={() => navigate("/my-bookings")}
            className="rounded-xl font-semibold"
          >
            View My Bookings
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate(`/track?tripId=${tripId}`)}
            className="rounded-xl font-semibold"
          >
            Live Radar
          </Button>
        </div>
      </div>
    )
  }

  if (pendingTripBookings.length === 0) {
    return (
      <div className="container max-w-md mx-auto py-24 px-4 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-muted text-muted-foreground flex items-center justify-center mx-auto">
          <Armchair className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold">No Active Seat Hold Found</h2>
        <p className="text-muted-foreground text-sm">
          You don&apos;t have any pending seat reservations for this trip, or
          your 10-minute checkout hold has expired.
        </p>
        <div className="pt-2 flex flex-wrap justify-center gap-3">
          <Button
            onClick={() => navigate(`/booking/${tripId}`)}
            className="rounded-xl font-semibold"
          >
            Select Seats
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/my-bookings")}
            className="rounded-xl font-semibold"
          >
            Check My Bookings
          </Button>
        </div>
      </div>
    )
  }

  // Real pricing breakdown aligned with ReceiptService (INR 25 statutory GST/platform fee per booking)
  const bookingBreakdown = pendingTripBookings.map((b: any) => {
    const pricing = resolveSeatPricing(b.seat, b.seat?.seatNumber || 1)
    return {
      bookingId: b.id,
      seatNumber: b.seat?.seatNumber,
      tierName: pricing.name,
      price: pricing.price,
    }
  })

  const priceBreakdown = calculateCheckoutPriceBreakdown(
    bookingBreakdown.map((item: any) => item.price)
  )

  const routeName =
    pendingTripBookings[0]?.trip?.route?.name || "Express Bus Journey"
  const busNumber = pendingTripBookings[0]?.trip?.bus?.number || "Luxury Coach"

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
      await new Promise((resolve) => setTimeout(resolve, 900))

      const { data } = await api.post("/payments/create-checkout-session", {
        tripId,
      })

      if (data.success) {
        queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
        queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
        toast.success("Payment successful! Your seats are confirmed.")
        navigate(data.url || "/my-bookings")
      } else {
        toast.error(data.message || "Unable to complete payment.")
        setIsProcessing(false)
      }
    } catch (error: any) {
      console.error("Payment failed", error)
      const msg =
        error.response?.data?.message ||
        "Payment authorization failed. Please try again."
      toast.error(msg)
      if (msg.toLowerCase().includes("expired")) {
        queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
        navigate(`/booking/${tripId}`)
      }
      setIsProcessing(false)
    }
  }

  const ringRadius = 15
  const ringCircumference = 2 * Math.PI * ringRadius
  const ringOffset =
    ringCircumference * (1 - Math.max(0, Math.min(1, percentRemaining / 100)))

  return (
    <div className="container max-w-lg mx-auto py-10 sm:py-12 px-4">
      <Card className="border-2 shadow-xl rounded-3xl overflow-hidden">
        <CardHeader className="text-center space-y-2 border-b bg-muted/20 pb-6">
          <div className="mx-auto w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center mb-1 text-primary">
            <CreditCard className="w-6 h-6" />
          </div>
          <CardTitle className="text-2xl font-extrabold tracking-tight">
            Complete Payment
          </CardTitle>
          <CardDescription className="text-xs">
            Review your reservation details and complete checkout before the
            hold expires.
          </CardDescription>

          {/* Real-time Hold Expiry Countdown HUD */}
          {firstBooking && (
            <div className="pt-3">
              {isExpired ? (
                <div className="p-3 rounded-2xl bg-destructive/10 border border-destructive/30 text-destructive text-xs font-semibold flex items-center justify-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>
                    Reservation Expired: Your 10-minute hold has ended and seats
                    are released.
                  </span>
                </div>
              ) : (
                <div
                  className={`p-3.5 rounded-2xl border transition-colors duration-200 ${
                    timeLeftSeconds < 120
                      ? "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400"
                      : "bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-400"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold mb-2">
                    <span className="flex items-center gap-2">
                      <svg
                        width="36"
                        height="36"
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
                          className="transition-[stroke-dashoffset] duration-700 ease-linear"
                        />
                      </svg>
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" /> Seat Hold Active
                      </span>
                    </span>
                    <span className="font-mono text-base tracking-wider font-extrabold tabular-nums">
                      {formattedCountdown}
                    </span>
                  </div>
                  <div className="w-full bg-background/60 rounded-full h-1.5 overflow-hidden">
                    <motion.div
                      className={`h-full w-full origin-left ${
                        timeLeftSeconds < 120 ? "bg-red-500" : "bg-amber-500"
                      }`}
                      animate={{ scaleX: percentRemaining / 100 }}
                      transition={{ duration: 0.4, ease: "linear" }}
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1.5 text-left tabular-nums">
                    Seats are locked exclusively for your session. Complete
                    payment within {minutes}m {seconds}s.
                  </p>
                </div>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent className="pt-6 space-y-5">
          {/* Payment Method Switcher */}
          <div className="grid grid-cols-2 bg-muted/60 p-1 rounded-2xl border gap-1">
            {[
              { id: "CARD" as const, label: "Card", icon: CreditCard },
              { id: "UPI" as const, label: "UPI Instant", icon: Smartphone },
            ].map((tab) => {
              const Icon = tab.icon
              const isActive = paymentMethod === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPaymentMethod(tab.id)}
                  className={`relative flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="payment-method-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : { type: "spring", duration: 0.25, bounce: 0.12 }
                      }
                      className="absolute inset-0 rounded-xl bg-background shadow-xs border border-border/70"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10 text-primary" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              )
            })}
          </div>

          {/* Interactive Payment Visual Preview */}
          <AnimatePresence mode="wait" initial={false}>
            {paymentMethod === "CARD" ? (
              <motion.div
                key="visual-card"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.96 }
                }
                animate={{ opacity: 1, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.96 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="space-y-2"
              >
                <div className="relative w-full h-48 [perspective:1000px]">
                  <motion.div
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { rotateY: isCvvFocused ? 180 : 0 }
                    }
                    transition={{ duration: 0.25, ease: EASE_OUT }}
                    style={{ transformStyle: "preserve-3d" }}
                    className="relative w-full h-full"
                  >
                    {/* Front Face */}
                    <div
                      style={{ backfaceVisibility: "hidden" }}
                      className={`absolute inset-0 rounded-2xl p-5 text-white shadow-2xl overflow-hidden bg-gradient-to-tr from-slate-900 via-blue-950 to-indigo-900 border border-white/15 flex flex-col justify-between ${
                        prefersReducedMotion && isCvvFocused ? "hidden" : ""
                      }`}
                    >
                      <div className="absolute -top-12 -right-12 w-36 h-36 bg-blue-500/20 rounded-full blur-2xl pointer-events-none" />
                      <div className="absolute -bottom-12 -left-12 w-36 h-36 bg-indigo-500/20 rounded-full blur-2xl pointer-events-none" />

                      <div className="flex justify-between items-start z-10">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-lg bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20">
                            <Bus className="w-4 h-4 text-blue-300" />
                          </div>
                          <div>
                            <span className="font-extrabold text-xs tracking-wider uppercase block">
                              BUZO LUXE
                            </span>
                            <span className="text-[9px] text-blue-200/70 font-mono tracking-widest">
                              TRANSIT PASS
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 opacity-80">
                          <span className="text-[10px] font-mono tracking-widest uppercase">
                            NFC
                          </span>
                          <div className="w-3.5 h-3.5 rounded-full border border-white/40 flex items-center justify-center">
                            <div className="w-1.5 h-1.5 rounded-full bg-white" />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 z-10 my-1">
                        <div className="w-10 h-7 rounded-md bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 border border-amber-300/60 shadow-xs flex items-center justify-center">
                          <div className="w-6 h-4 border border-amber-800/40 rounded-xs" />
                        </div>
                      </div>

                      <div className="z-10 font-mono text-lg tracking-widest text-slate-100 font-bold truncate tabular-nums">
                        {cardNumber || "•••• •••• •••• ••••"}
                      </div>

                      <div className="flex justify-between items-end z-10 text-xs gap-2">
                        <div className="min-w-0">
                          <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-semibold">
                            Cardholder
                          </span>
                          <span className="font-bold tracking-wide uppercase text-sm truncate max-w-[200px] block">
                            {cardName || "YOUR NAME"}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-semibold">
                            Expires
                          </span>
                          <span className="font-mono font-bold text-sm tracking-widest tabular-nums">
                            {expiry || "MM/YY"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Back Face (CVV Focus Flip) */}
                    <div
                      style={{
                        backfaceVisibility: "hidden",
                        transform: prefersReducedMotion
                          ? undefined
                          : "rotateY(180deg)",
                      }}
                      className={`absolute inset-0 rounded-2xl py-5 text-white shadow-2xl overflow-hidden bg-gradient-to-tr from-slate-900 via-slate-800 to-blue-950 border border-white/15 flex flex-col justify-between ${
                        prefersReducedMotion && !isCvvFocused ? "hidden" : ""
                      }`}
                    >
                      <div className="w-full h-10 bg-black/80 mt-2" />
                      <div className="px-5 space-y-2">
                        <div className="text-[9px] uppercase tracking-widest text-slate-300 font-semibold text-right">
                          Security Code (CVV)
                        </div>
                        <div className="h-10 bg-white/95 text-slate-900 rounded-lg px-3 flex items-center justify-between font-mono">
                          <span className="text-[11px] text-slate-500 italic">
                            Authorized Signature
                          </span>
                          <span className="font-black text-base tracking-widest tabular-nums">
                            {cvv ? cvv : "•••"}
                          </span>
                        </div>
                      </div>
                      <div className="px-5 flex items-center justify-between text-[10px] text-slate-400">
                        <span className="font-mono">BUZO SECURE PAY</span>
                        <span className="flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          256-bit TLS
                        </span>
                      </div>
                    </div>
                  </motion.div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setCardName(user?.name || "Alex Mercer")
                      setCardNumber("4532 8901 2345 8920")
                      setExpiry("08/29")
                      setCvv("420")
                      toast.success("Demo payment credentials filled")
                    }}
                    className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    ⚡ Fill Demo Card Details
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="visual-upi"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.96 }
                }
                animate={{ opacity: 1, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.96 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="rounded-2xl p-5 bg-gradient-to-br from-primary/10 via-card to-emerald-500/10 border border-primary/25 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-foreground">
                        UPI Instant Collect
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Zero-surcharge instant authorization
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25 text-[10px] font-bold"
                  >
                    Instant
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {["passenger@okaxis", "traveler@ybl", "buzo@upi"].map(
                    (handle) => (
                      <button
                        key={handle}
                        type="button"
                        onClick={() => setUpiId(handle)}
                        className={`text-[11px] px-2.5 py-1 rounded-lg border font-mono transition-colors cursor-pointer ${
                          upiId === handle
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background hover:bg-secondary border-border text-muted-foreground"
                        }`}
                      >
                        {handle}
                      </button>
                    )
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Summary & Statutory Fee Breakdown */}
          <div className="bg-secondary/40 rounded-2xl p-4 border border-border/70 space-y-3">
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Journey Route
                </span>
                <p className="font-black text-sm text-foreground flex items-center gap-1.5 mt-0.5 truncate">
                  <Bus className="w-3.5 h-3.5 text-primary shrink-0" />{" "}
                  <span className="truncate">{routeName}</span>
                </p>
              </div>
              <Badge
                variant="outline"
                className="text-xs font-mono bg-primary/5 text-primary border-primary/20 shrink-0"
              >
                {busNumber}
              </Badge>
            </div>

            <div className="pt-2 border-t border-border/50 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Reserved Seats ({bookingBreakdown.length})
              </span>
              <div className="space-y-1">
                {bookingBreakdown.map((item: any) => (
                  <div
                    key={item.bookingId}
                    className="flex justify-between items-center text-xs gap-2"
                  >
                    <span className="font-medium flex items-center gap-1.5 min-w-0">
                      <Armchair className="w-3 h-3 text-primary shrink-0" />
                      <span className="tabular-nums shrink-0">
                        Seat {item.seatNumber}
                      </span>
                      <span className="text-[10px] text-muted-foreground truncate">
                        ({item.tierName})
                      </span>
                    </span>
                    <span className="font-bold tabular-nums shrink-0">
                      ₹{item.price}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2.5 border-t border-border/50 space-y-1.5 text-xs">
              <div className="flex justify-between items-center text-muted-foreground">
                <span>Seat Subtotal</span>
                <span className="font-semibold text-foreground tabular-nums">
                  ₹{priceBreakdown.seatSubtotal}
                </span>
              </div>
              <div className="flex justify-between items-center text-muted-foreground">
                <span>
                  Platform Fee &amp; Statutory GST (₹{PLATFORM_GST_FEE_PER_SEAT}{" "}
                  × {bookingBreakdown.length})
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  ₹{priceBreakdown.platformAndGstFee}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-border/50 flex justify-between items-baseline gap-2">
              <div>
                <p className="text-xs text-muted-foreground">Total Payable</p>
                <p className="text-3xl font-black text-primary tabular-nums">
                  ₹{priceBreakdown.totalPayable}
                </p>
              </div>
              <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" /> 100% Encrypted
              </div>
            </div>
          </div>

          {!isExpired ? (
            <form
              id="payment-form"
              onSubmit={handlePayment}
              className="space-y-4"
            >
              <AnimatePresence mode="wait" initial={false}>
                {paymentMethod === "CARD" ? (
                  <motion.div
                    key="form-card"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-4"
                  >
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="name"
                        className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                      >
                        Cardholder Name
                      </Label>
                      <Input
                        id="name"
                        value={cardName}
                        onChange={(e) => setCardName(e.target.value)}
                        placeholder="John Doe"
                        className="h-11 rounded-xl bg-background/80"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="card"
                        className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                      >
                        Card Number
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
                        className="h-11 rounded-xl font-mono bg-background/80 tabular-nums"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="expiry"
                          className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                        >
                          Expiry Date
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
                          className="h-11 rounded-xl font-mono bg-background/80 tabular-nums"
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="cvv"
                          className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                        >
                          CVV / CVC
                        </Label>
                        <Input
                          id="cvv"
                          type="password"
                          value={cvv}
                          onFocus={() => setIsCvvFocused(true)}
                          onBlur={() => setIsCvvFocused(false)}
                          onChange={(e) =>
                            setCvv(
                              e.target.value.replace(/\D/g, "").slice(0, 4)
                            )
                          }
                          placeholder="•••"
                          maxLength={4}
                          inputMode="numeric"
                          className="h-11 rounded-xl font-mono bg-background/80 tabular-nums"
                          required
                        />
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="form-upi"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-1.5"
                  >
                    <Label
                      htmlFor="upi"
                      className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                    >
                      UPI ID / VPA
                    </Label>
                    <Input
                      id="upi"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="yourname@okaxis"
                      className="h-11 rounded-xl font-mono bg-background/80"
                      required
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Instant test authorization — no real debit will occur.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </form>
          ) : (
            <div className="text-center py-6 space-y-3">
              <p className="text-sm text-muted-foreground">
                Your reservation has expired. You can release any lingering hold
                and select new seats.
              </p>
              <Button
                onClick={() => navigate(`/booking/${tripId}`)}
                className="rounded-xl w-full"
              >
                <ArrowLeft className="w-4 h-4 mr-2" /> Select New Seats
              </Button>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex flex-col space-y-3 border-t border-border/60 bg-muted/10 p-6">
          {!isExpired ? (
            <>
              <Button
                form="payment-form"
                type="submit"
                className="w-full h-12 text-sm font-bold rounded-xl shadow-lg shadow-primary/25 gap-2 tabular-nums"
                disabled={isProcessing || isCancelling}
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Authorizing
                    Payment...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Pay ₹
                    {priceBreakdown.totalPayable} &amp; Confirm Reservation
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCancelReservation}
                disabled={isCancelling || isProcessing}
                className="text-xs text-muted-foreground hover:text-destructive w-full"
              >
                {isCancelling
                  ? "Cancelling..."
                  : "Cancel & Release Reserved Seats"}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(`/booking/${tripId}`)}
              className="w-full h-11 rounded-xl"
            >
              Back to Seat Selection
            </Button>
          )}
          <p className="text-[11px] text-center text-muted-foreground">
            10-minute anti-concurrency hold active. Once paid, your seat is
            permanently guaranteed.
          </p>
        </CardFooter>
      </Card>
    </div>
  )
}
