import { useState, useMemo, useEffect } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { QRCodeSVG } from "qrcode.react"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import {
  Ticket,
  Map,
  Calendar,
  Trash2,
  FileText,
  Mail,
  Loader2,
  Printer,
  X,
  ArrowRight,
  Bus,
  ShieldCheck,
  Clock,
  AlertCircle,
  Search,
  RotateCcw,
} from "lucide-react"
import { toast } from "sonner"

import { api } from "@/lib/axios"
import { resolveSeatPricing } from "@/lib/seat-pricing"
import { useAuthStore } from "@/stores/auth.store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"

type BookingFilter = "ALL" | "UPCOMING" | "PENDING" | "PAST"

const EASE_OUT = [0.23, 1, 0.32, 1] as const

function extractOriginDestination(trip: any): {
  origin: string
  destination: string
} {
  const rawStops = Array.isArray(trip?.route?.stops) ? trip.route.stops : []
  const sortedStops = [...rawStops].sort(
    (a, b) => (a?.order ?? 0) - (b?.order ?? 0)
  )
  const firstStopName = sortedStops[0]?.stop?.name
  const lastStopName = sortedStops[sortedStops.length - 1]?.stop?.name

  if (firstStopName && lastStopName) {
    return { origin: firstStopName, destination: lastStopName }
  }

  const routeName = typeof trip?.route?.name === "string" ? trip.route.name : ""
  const parts = routeName
    .split(/\s*(?:->|→|—|–|-|\bto\b)\s*/i)
    .map((s: string) => s.trim())
    .filter(Boolean)

  if (parts.length >= 2) {
    return { origin: parts[0], destination: parts[parts.length - 1] }
  }

  return {
    origin: firstStopName || parts[0] || "Departure Station",
    destination: lastStopName || "Arrival Terminal",
  }
}

function buildBarcodeWidths(seed: string): number[] {
  const input = seed || "BUZO-BOARDING-PASS"
  const widths: number[] = []
  for (let i = 0; i < 48; i++) {
    const code = input.charCodeAt(i % input.length) + i * 17
    const bucket = code % 4
    widths.push(bucket === 0 ? 4 : bucket === 1 ? 3 : bucket === 2 ? 2 : 1)
  }
  return widths
}

export function MyBookingsPage() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const queryClient = useQueryClient()
  const prefersReducedMotion = useReducedMotion()

  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [cancelTarget, setCancelTarget] = useState<any | null>(null)
  const [boardingPassTarget, setBoardingPassTarget] = useState<any | null>(null)
  const [filter, setFilter] = useState<BookingFilter>("ALL")
  const [searchQuery, setSearchQuery] = useState("")

  useEffect(() => {
    if (!cancelTarget && !boardingPassTarget) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (boardingPassTarget) setBoardingPassTarget(null)
        else if (cancelTarget) setCancelTarget(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [cancelTarget, boardingPassTarget])

  const {
    data: bookings,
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

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/bookings/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
      queryClient.invalidateQueries({ queryKey: ["seats"] })
      toast.success("Booking cancelled successfully")
    },
    onError: () => toast.error("Failed to cancel booking"),
  })

  const emailReceiptMutation = useMutation({
    mutationFn: async (bookingId: string) => {
      const { data } = await api.post(`/bookings/${bookingId}/receipt/email`)
      return data
    },
    onSuccess: () => {
      toast.success("Receipt sent to your email!")
    },
    onError: () => {
      toast.error("Failed to email receipt")
    },
  })

  const handleDownloadReceipt = async (bookingId: string) => {
    try {
      setDownloadingId(bookingId)
      const response = await api.get(`/bookings/${bookingId}/receipt`, {
        responseType: "blob",
      })
      const blob = new Blob([response.data], { type: "application/pdf" })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `buzo-receipt-${bookingId}.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
      toast.success("Receipt downloaded successfully")
    } catch (error) {
      console.error("Failed to download receipt:", error)
      toast.error("Failed to download receipt")
    } finally {
      setDownloadingId(null)
    }
  }

  const normalizedBookings = useMemo(
    () => (Array.isArray(bookings) ? bookings : []),
    [bookings]
  )

  const counts = useMemo(() => {
    let upcoming = 0
    let pending = 0
    let past = 0

    for (const b of normalizedBookings) {
      const isPast =
        b.trip?.status === "COMPLETED" || b.trip?.status === "CANCELLED"
      if (isPast) {
        past++
      } else {
        upcoming++
        if (b.paymentStatus === "PENDING") {
          pending++
        }
      }
    }

    return {
      ALL: normalizedBookings.length,
      UPCOMING: upcoming,
      PENDING: pending,
      PAST: past,
    }
  }, [normalizedBookings])

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()

    return normalizedBookings.filter((b: any) => {
      const isPast =
        b.trip?.status === "COMPLETED" || b.trip?.status === "CANCELLED"

      if (filter === "UPCOMING" && isPast) return false
      if (filter === "PENDING" && (isPast || b.paymentStatus !== "PENDING")) {
        return false
      }
      if (filter === "PAST" && !isPast) return false

      if (!q) return true

      const routeName = (b.trip?.route?.name || "").toLowerCase()
      const busNum = (b.trip?.bus?.number || "").toLowerCase()
      const bookingId = (b.id || "").toLowerCase()
      const seatStr = b.seat?.seatNumber ? String(b.seat.seatNumber) : ""
      const stopNames = Array.isArray(b.trip?.route?.stops)
        ? b.trip.route.stops
            .map((s: any) => s?.stop?.name || "")
            .join(" ")
            .toLowerCase()
        : ""

      return (
        routeName.includes(q) ||
        busNum.includes(q) ||
        bookingId.includes(q) ||
        seatStr === q ||
        `seat ${seatStr}`.includes(q) ||
        stopNames.includes(q)
      )
    })
  }, [normalizedBookings, filter, searchQuery])

  if (!user) {
    return (
      <div className="container mx-auto px-4 py-20 max-w-md text-center space-y-4">
        <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
          <Ticket className="h-7 w-7" />
        </div>
        <h2 className="text-2xl font-bold">Sign In to View Bookings</h2>
        <p className="text-sm text-muted-foreground">
          Access your upcoming trips, boarding passes, and downloadable tax
          receipts.
        </p>
        <Button
          onClick={() =>
            navigate(
              `/login?redirect=${encodeURIComponent("/my-bookings")}`
            )
          }
          className="rounded-xl font-semibold"
        >
          Log In
        </Button>
      </div>
    )
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case "PENDING":
        return "bg-amber-500/10 text-amber-600 border-amber-300"
      case "PAID":
        return "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/30"
      case "FAILED":
        return "bg-destructive/10 text-destructive border-destructive/20"
      case "REFUNDED":
        return "bg-muted text-muted-foreground"
      default:
        return "bg-muted text-muted-foreground"
    }
  }

  const upcomingBookings = filteredBookings.filter(
    (b: any) => b.trip?.status !== "COMPLETED" && b.trip?.status !== "CANCELLED"
  )

  const pastBookings = filteredBookings.filter(
    (b: any) => b.trip?.status === "COMPLETED" || b.trip?.status === "CANCELLED"
  )

  const filterTabs: { id: BookingFilter; label: string }[] = [
    { id: "ALL", label: "All" },
    { id: "UPCOMING", label: "Upcoming" },
    { id: "PENDING", label: "Pending Hold" },
    { id: "PAST", label: "Past" },
  ]

  const renderBookingCard = (booking: any) => {
    const isEligibleForReceipt =
      booking.paymentStatus === "PAID" || booking.trip?.status === "COMPLETED"
    const seatPricing = resolveSeatPricing(
      booking.seat,
      booking.seat?.seatNumber || 1
    )
    const isPending = booking.paymentStatus === "PENDING"
    const createdMs = booking.createdAt
      ? new Date(booking.createdAt).getTime()
      : Date.now()
    const bookingAgeMs = Date.now() - createdMs
    const isHoldExpired = isPending && bookingAgeMs > 10 * 60 * 1000
    const remainingHoldMinutes =
      isPending && !isHoldExpired
        ? Math.max(1, Math.ceil((10 * 60 * 1000 - bookingAgeMs) / 60000))
        : 0
    const depDate = booking.trip?.departureTime
      ? new Date(booking.trip.departureTime)
      : null

    return (
      <Card
        key={booking.id}
        className="overflow-hidden transition-shadow duration-200 hover:shadow-md border-border/50"
      >
        <div className="md:flex">
          {/* Left Side: Ticket Visual */}
          <div className="bg-primary/5 p-6 border-b md:border-b-0 md:border-r border-dashed border-primary/20 md:w-48 flex flex-col items-center justify-center shrink-0">
            <div className="text-center">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                Seat
              </div>
              <div className="text-5xl font-black text-primary tabular-nums">
                {booking.seat?.seatNumber ?? "—"}
              </div>
              <div className="text-[10px] font-semibold text-muted-foreground mt-1.5 px-2 py-0.5 rounded-full bg-background border truncate max-w-[150px]">
                {seatPricing.name}
              </div>
              <div className="text-sm font-extrabold text-foreground mt-1 tabular-nums">
                ₹{seatPricing.price}
              </div>
            </div>
          </div>

          {/* Right Side: Details */}
          <div className="flex-1 min-w-0 p-6 flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-3 mb-2">
                <h3 className="text-xl font-bold min-w-0 break-words">
                  {booking.trip?.route?.name || "Express Route"}
                </h3>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {isHoldExpired ? (
                    <Badge
                      variant="outline"
                      className="bg-destructive/10 text-destructive border-destructive/20 font-semibold flex items-center gap-1 whitespace-nowrap"
                    >
                      <AlertCircle className="w-3 h-3" /> EXPIRED (UNPAID)
                    </Badge>
                  ) : isPending ? (
                    <Badge
                      variant="outline"
                      className="bg-amber-500/10 text-amber-600 border-amber-300 font-semibold flex items-center gap-1 whitespace-nowrap tabular-nums"
                    >
                      <Clock className="w-3 h-3" /> HELD ({remainingHoldMinutes}
                      m left)
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className={`${getStatusColor(
                        booking.paymentStatus
                      )} whitespace-nowrap`}
                    >
                      {booking.paymentStatus}
                    </Badge>
                  )}
                  {booking.trip?.status === "COMPLETED" && (
                    <Badge
                      variant="secondary"
                      className="bg-muted text-muted-foreground text-[10px]"
                    >
                      COMPLETED
                    </Badge>
                  )}
                  {booking.trip?.status === "CANCELLED" && (
                    <Badge variant="destructive" className="text-[10px]">
                      CANCELLED
                    </Badge>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 text-sm">
                <div className="flex items-start space-x-2 min-w-0">
                  <Calendar className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium">Departure</p>
                    <p className="text-muted-foreground tabular-nums">
                      {depDate && !Number.isNaN(depDate.getTime())
                        ? depDate.toLocaleString()
                        : "Schedule TBA"}
                    </p>
                  </div>
                </div>
                <div className="flex items-start space-x-2 min-w-0">
                  <Map className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium">Bus Details</p>
                    <p className="text-muted-foreground truncate">
                      {booking.trip?.bus?.number || "Coach TBA"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t pt-4">
              <div className="font-mono text-xs text-muted-foreground break-all">
                ID: {booking.id}
              </div>

              <div className="flex flex-wrap gap-2">
                {isHoldExpired ? (
                  <Button
                    variant="outline"
                    className="border-destructive/30 text-destructive hover:bg-destructive/10 font-semibold"
                    onClick={() => navigate(`/booking/${booking.tripId}`)}
                  >
                    Hold Expired — Rebook
                  </Button>
                ) : isPending ? (
                  <Button
                    className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs"
                    onClick={() => navigate(`/payment?tripId=${booking.tripId}`)}
                  >
                    Pay Now
                  </Button>
                ) : null}

                {isEligibleForReceipt && (
                  <>
                    <Button
                      variant="outline"
                      className="border-primary/20 text-primary hover:bg-primary/5"
                      onClick={() => handleDownloadReceipt(booking.id)}
                      disabled={downloadingId === booking.id}
                    >
                      {downloadingId === booking.id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <FileText className="mr-2 h-4 w-4" />
                      )}
                      Download Invoice
                    </Button>
                    <Button
                      variant="outline"
                      className="border-border text-foreground hover:bg-muted"
                      onClick={() => emailReceiptMutation.mutate(booking.id)}
                      disabled={
                        emailReceiptMutation.isPending &&
                        emailReceiptMutation.variables === booking.id
                      }
                    >
                      {emailReceiptMutation.isPending &&
                      emailReceiptMutation.variables === booking.id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Mail className="mr-2 h-4 w-4" />
                      )}
                      Email Receipt
                    </Button>
                  </>
                )}

                {booking.paymentStatus === "PAID" && (
                  <Button
                    className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs"
                    onClick={() => setBoardingPassTarget(booking)}
                  >
                    <Ticket className="mr-2 h-4 w-4" /> Boarding Pass
                  </Button>
                )}

                {booking.paymentStatus === "PAID" &&
                  booking.trip?.status !== "COMPLETED" &&
                  booking.trip?.status !== "CANCELLED" && (
                    <Button
                      variant="outline"
                      className="bg-primary/5 border-primary/20 text-primary hover:bg-primary/10"
                      onClick={() =>
                        navigate(`/track?tripId=${booking.tripId}`)
                      }
                    >
                      <Map className="mr-2 h-4 w-4" /> Live Track Bus
                    </Button>
                  )}

                {booking.trip?.status !== "COMPLETED" &&
                  booking.trip?.status !== "CANCELLED" && (
                    <Button
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setCancelTarget(booking)}
                      disabled={cancelMutation.isPending}
                    >
                      <Trash2 className="h-4 w-4 mr-2" /> Cancel Ticket
                    </Button>
                  )}
              </div>
            </div>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight">My Bookings</h1>
        <p className="text-muted-foreground mt-2">
          Manage your upcoming trips, boarding passes, and past travels.
        </p>
      </div>

      {/* Filter Tabs + Quick Search */}
      {!isLoading && !isError && normalizedBookings.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div className="flex flex-wrap bg-muted/60 p-1 rounded-2xl border gap-1 self-start">
            {filterTabs.map((tab) => {
              const isActive = filter === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`relative px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="bookings-filter-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : { type: "spring", duration: 0.25, bounce: 0.12 }
                      }
                      className="absolute inset-0 rounded-xl bg-background shadow-xs border border-border/60"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                  <span className="relative z-10 text-[10px] px-1.5 py-0.2 rounded-full bg-muted text-muted-foreground tabular-nums">
                    {counts[tab.id]}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search route, ID, or seat..."
              className="pl-9 pr-8 h-9 rounded-xl text-xs bg-card"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ))
        ) : isError ? (
          <Card className="border-destructive/30">
            <CardContent className="p-10 text-center flex flex-col items-center space-y-3">
              <AlertCircle className="h-10 w-10 text-destructive" />
              <h3 className="text-lg font-bold">Failed to Load Bookings</h3>
              <p className="text-sm text-muted-foreground max-w-sm">
                Could not retrieve your trips right now. Please check your
                connection and retry.
              </p>
              <Button onClick={() => refetch()} className="gap-2 rounded-xl">
                <RotateCcw className="w-4 h-4" /> Retry
              </Button>
            </CardContent>
          </Card>
        ) : normalizedBookings.length === 0 ? (
          <Card className="border-dashed border-2 bg-muted/5">
            <CardContent className="p-12 text-center flex flex-col items-center">
              <div className="h-16 w-16 bg-muted rounded-full flex items-center justify-center mb-4">
                <Ticket className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-xl font-bold mb-2">No bookings yet</h3>
              <p className="text-muted-foreground mb-6">
                You haven&apos;t booked any trips. Ready to explore?
              </p>
              <Button onClick={() => navigate("/")}>Book a Ticket</Button>
            </CardContent>
          </Card>
        ) : filteredBookings.length === 0 ? (
          <Card className="border-dashed border-2 bg-muted/5">
            <CardContent className="p-10 text-center flex flex-col items-center space-y-3">
              <Search className="h-8 w-8 text-muted-foreground" />
              <h3 className="text-lg font-bold">
                No bookings match your filter
              </h3>
              <p className="text-sm text-muted-foreground">
                Try clearing your search or switching booking tabs.
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  setFilter("ALL")
                  setSearchQuery("")
                }}
                className="rounded-xl"
              >
                Reset Filters
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {upcomingBookings.length > 0 && (
              <div className="mb-10">
                <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-primary" />
                  {filter === "PENDING" ? "Pending Holds" : "Upcoming Trips"}
                </h2>
                <div className="space-y-4">
                  {upcomingBookings.map(renderBookingCard)}
                </div>
              </div>
            )}

            {pastBookings.length > 0 && (
              <div>
                <h2 className="text-xl font-semibold mb-4 flex items-center gap-2 text-muted-foreground">
                  <Map className="h-5 w-5" />
                  Past History
                </h2>
                <div className="space-y-4">
                  {pastBookings.map(renderBookingCard)}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Cancellation Confirmation Modal */}
      <AnimatePresence>
        {cancelTarget && (
          <motion.div
            key="cancel-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !cancelMutation.isPending) {
                setCancelTarget(null)
              }
            }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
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
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="max-w-md w-full"
            >
              <Card className="w-full border-2 border-destructive/20 shadow-2xl rounded-3xl overflow-hidden bg-card">
                <div className="p-6 space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
                    <Trash2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-foreground">
                      Cancel Ticket Reservation
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Are you sure you want to cancel your seat reservation for{" "}
                      <strong className="text-foreground">
                        Seat {cancelTarget.seat?.seatNumber}
                      </strong>{" "}
                      on{" "}
                      <strong className="text-foreground">
                        {cancelTarget.trip?.route?.name}
                      </strong>
                      ?
                    </p>
                    <div className="mt-3 p-3 rounded-xl bg-muted/40 text-xs text-muted-foreground border">
                      This seat will be immediately released back to the
                      inventory and made available for other travelers.
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      variant="outline"
                      onClick={() => setCancelTarget(null)}
                      className="rounded-xl"
                      disabled={cancelMutation.isPending}
                    >
                      Keep Ticket
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() => {
                        cancelMutation.mutate(cancelTarget.id, {
                          onSettled: () => setCancelTarget(null),
                        })
                      }}
                      disabled={cancelMutation.isPending}
                      className="rounded-xl font-bold"
                    >
                      {cancelMutation.isPending ? (
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      ) : null}
                      {cancelMutation.isPending
                        ? "Cancelling..."
                        : "Confirm Cancellation"}
                    </Button>
                  </div>
                </div>
              </Card>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Digital Boarding Pass Modal */}
      <AnimatePresence>
        {boardingPassTarget &&
          (() => {
            const seatNumber = boardingPassTarget.seat?.seatNumber || 1
            const targetPricing = resolveSeatPricing(
              boardingPassTarget.seat,
              seatNumber
            )
            const { origin, destination } = extractOriginDestination(
              boardingPassTarget.trip
            )
            const depTime = boardingPassTarget.trip?.departureTime
              ? new Date(boardingPassTarget.trip.departureTime)
              : null
            const arrTime = boardingPassTarget.trip?.arrivalTime
              ? new Date(boardingPassTarget.trip.arrivalTime)
              : null
            const coachCapacity =
              Number(boardingPassTarget.trip?.bus?.capacity) || 40
            const deckLayout =
              coachCapacity > 20
                ? seatNumber > 20
                  ? "Upper Deck"
                  : "Lower Deck"
                : "Main Deck"
            const passRef = `BZ-${String(boardingPassTarget.id)
              .substring(0, 8)
              .toUpperCase()}`
            const qrPayload = JSON.stringify({
              ref: passRef,
              bookingId: boardingPassTarget.id,
              tripId: boardingPassTarget.tripId,
              seat: boardingPassTarget.seat?.seatNumber,
            })
            const barcodeWidths = buildBarcodeWidths(boardingPassTarget.id)

            return (
              <motion.div
                key="boarding-pass-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    setBoardingPassTarget(null)
                  }
                }}
                className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
              >
                <style>{`
                  @media print {
                    body * {
                      visibility: hidden !important;
                    }
                    #printable-boarding-pass, #printable-boarding-pass * {
                      visibility: visible !important;
                    }
                    #printable-boarding-pass {
                      position: fixed !important;
                      left: 0 !important;
                      top: 0 !important;
                      width: 100% !important;
                      max-width: 650px !important;
                      margin: 0 auto !important;
                      box-shadow: none !important;
                      background: #ffffff !important;
                      color: #000000 !important;
                      border: 2px solid #000000 !important;
                    }
                    #printable-boarding-pass .ticket-notch-circle {
                      background-color: #ffffff !important;
                      border-color: #000000 !important;
                    }
                    .no-print {
                      display: none !important;
                    }
                  }
                `}</style>

                <motion.div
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
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="max-w-md w-full space-y-4 my-8"
                >
                  {/* Ticket Card */}
                  <div
                    id="printable-boarding-pass"
                    className="bg-card border-2 border-primary/20 rounded-3xl shadow-2xl overflow-hidden relative text-card-foreground"
                  >
                    {/* Header Banner */}
                    <div className="bg-primary text-primary-foreground p-5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
                          <Bus className="w-5 h-5 text-white" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-extrabold text-base tracking-wide leading-tight truncate">
                            BUZO EXPRESS
                          </h3>
                          <p className="text-[10px] text-primary-foreground/80 font-medium tracking-wider uppercase truncate">
                            Executive AC Luxury Coach
                          </p>
                        </div>
                      </div>
                      <div className="text-right flex items-center gap-3 shrink-0">
                        <div>
                          <span className="text-[9px] font-bold uppercase tracking-widest text-primary-foreground/75 block">
                            Class
                          </span>
                          <span className="text-xs font-black tracking-wide bg-white/20 px-2 py-0.5 rounded-full">
                            {targetPricing.tier.startsWith("PREMIUM")
                              ? "PREMIUM"
                              : "EXECUTIVE"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBoardingPassTarget(null)}
                          aria-label="Close boarding pass"
                          className="no-print p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Journey Waypoints */}
                    <div className="p-6 bg-gradient-to-b from-primary/5 to-transparent border-b border-dashed border-border/70">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                            Origin
                          </span>
                          <h4
                            className="text-lg sm:text-xl font-black text-foreground tracking-tight mt-0.5 truncate"
                            title={origin}
                          >
                            {origin}
                          </h4>
                          <p className="text-xs font-bold text-primary mt-1 tabular-nums">
                            {depTime && !Number.isNaN(depTime.getTime())
                              ? depTime.toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "TBA"}
                          </p>
                        </div>

                        <div className="flex flex-col items-center px-1 shrink-0">
                          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-1">
                            <ArrowRight className="w-4 h-4" />
                          </div>
                          <span className="text-[9px] font-mono font-medium text-muted-foreground whitespace-nowrap">
                            Direct Route
                          </span>
                        </div>

                        <div className="flex-1 min-w-0 text-right">
                          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                            Destination
                          </span>
                          <h4
                            className="text-lg sm:text-xl font-black text-foreground tracking-tight mt-0.5 truncate"
                            title={destination}
                          >
                            {destination}
                          </h4>
                          <p className="text-xs font-bold text-muted-foreground mt-1 tabular-nums">
                            {arrTime && !Number.isNaN(arrTime.getTime())
                              ? arrTime.toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "TBA"}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Perforated Notches */}
                    <div className="relative flex items-center justify-between px-4 -my-3 z-10">
                      <div className="ticket-notch-circle w-6 h-6 rounded-full bg-background -ml-7 border border-border/80 shrink-0" />
                      <div className="w-full border-t-2 border-dashed border-border/80" />
                      <div className="ticket-notch-circle w-6 h-6 rounded-full bg-background -mr-7 border border-border/80 shrink-0" />
                    </div>

                    {/* Ticket Details Grid */}
                    <div className="p-6 grid grid-cols-3 gap-y-4 gap-x-2 text-xs border-b border-border/50">
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Passenger
                        </span>
                        <span className="font-bold text-foreground text-sm truncate block mt-0.5">
                          {user?.name || "Passenger"}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Seat &amp; Tier
                        </span>
                        <span className="font-extrabold text-primary text-sm flex items-center gap-1 mt-0.5 tabular-nums">
                          Seat {boardingPassTarget.seat?.seatNumber ?? "—"}
                          <span className="text-[9px] font-medium text-muted-foreground truncate">
                            ({targetPricing.name.split(" ")[0]})
                          </span>
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Deck Layout
                        </span>
                        <span className="font-bold text-foreground text-sm block mt-0.5 truncate">
                          {deckLayout}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Coach Bus
                        </span>
                        <span className="font-mono font-bold text-foreground text-sm block mt-0.5 truncate">
                          {boardingPassTarget.trip?.bus?.number || "BUZO-01"}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Departure Date
                        </span>
                        <span className="font-bold text-foreground text-xs block mt-0.5 tabular-nums">
                          {depTime && !Number.isNaN(depTime.getTime())
                            ? depTime.toLocaleDateString(undefined, {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })
                            : "TBA"}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Platform Bay
                        </span>
                        <span className="font-bold text-foreground text-sm block mt-0.5">
                          Bay 04
                        </span>
                      </div>
                    </div>

                    {/* Real Scannable QR Code & Deterministic Barcode Verification Area */}
                    <div className="p-6 bg-muted/20 flex flex-col items-center text-center space-y-4">
                      <div className="p-3 bg-white rounded-2xl shadow-sm border border-border/80">
                        <QRCodeSVG
                          value={qrPayload}
                          size={128}
                          level="M"
                          bgColor="#ffffff"
                          fgColor="#0f172a"
                        />
                      </div>

                      {/* Deterministic Optical Barcode Graphic */}
                      <div className="w-full max-w-[280px] space-y-1.5">
                        <div
                          className="h-9 flex items-center justify-center gap-[2px] overflow-hidden opacity-90"
                          aria-hidden="true"
                        >
                          {barcodeWidths.map((barWidth, i) => (
                            <div
                              key={i}
                              style={{ width: `${barWidth}px` }}
                              className="bg-foreground print:bg-black h-full shrink-0"
                            />
                          ))}
                        </div>
                        <div className="font-mono text-[11px] font-bold tracking-widest text-muted-foreground uppercase tabular-nums">
                          {passRef} • VERIFIED PAID
                        </div>
                        <p className="text-[10px] text-muted-foreground flex items-center justify-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-green-600 shrink-0" />
                          Present this digital boarding pass at the bus entrance
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons Below Ticket (Hidden on Print) */}
                  <div className="no-print flex items-center justify-between gap-3 pt-2">
                    <Button
                      variant="outline"
                      onClick={() => window.print()}
                      className="flex-1 bg-card hover:bg-secondary font-bold text-xs rounded-xl h-11"
                    >
                      <Printer className="w-4 h-4 mr-2 text-primary" />
                      Print / Save Pass
                    </Button>

                    <Button
                      variant="outline"
                      onClick={() => {
                        const targetTripId = boardingPassTarget.tripId
                        setBoardingPassTarget(null)
                        navigate(`/track?tripId=${targetTripId}`)
                      }}
                      className="flex-1 bg-card hover:bg-secondary font-bold text-xs rounded-xl h-11"
                    >
                      <Map className="w-4 h-4 mr-2 text-primary" />
                      Track Coach
                    </Button>

                    <Button
                      onClick={() => setBoardingPassTarget(null)}
                      className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs rounded-xl h-11 px-5"
                    >
                      Close
                    </Button>
                  </div>
                </motion.div>
              </motion.div>
            )
          })()}
      </AnimatePresence>
    </div>
  )
}
