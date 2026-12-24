import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { LayoutGroup, motion } from "motion/react"
import { QRCodeSVG } from "qrcode.react"
import {
  AlertCircle,
  ArrowRight,
  Bus,
  Calendar,
  Clock,
  FileText,
  Loader2,
  Mail,
  Map,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Ticket,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Modal } from "@/components/ui/modal"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/axios"
import { TAB_SPRING } from "@/lib/motion"
import {
  extractOriginDestination,
  getOrderedStops,
  type Trip,
  type TripSeat,
} from "@/lib/routes"
import { resolveSeatPricing } from "@/lib/seat-pricing"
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

type BookingFilter = "ALL" | "UPCOMING" | "PENDING" | "PAST"

function buildBarcodeWidths(seed: string): number[] {
  const input = seed || "BUZO-BOARDING-PASS"
  const widths: number[] = []
  for (let i = 0; i < 44; i++) {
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

  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [cancelTarget, setCancelTarget] = useState<BookingRecord | null>(null)
  const [boardingPassTarget, setBoardingPassTarget] =
    useState<BookingRecord | null>(null)
  const [filter, setFilter] = useState<BookingFilter>("ALL")
  const [searchQuery, setSearchQuery] = useState("")
  const [nowMs, setNowMs] = useState(() => Date.now())

  const {
    data: bookings,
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

  const normalizedBookings = useMemo(
    () => (Array.isArray(bookings) ? bookings : []),
    [bookings]
  )

  const hasPendingBookings = useMemo(
    () =>
      normalizedBookings.some(
        (b) =>
          b.paymentStatus === "PENDING" &&
          b.trip?.status !== "COMPLETED" &&
          b.trip?.status !== "CANCELLED"
      ),
    [normalizedBookings]
  )

  // Tick every 30s ONLY while held (PENDING) bookings exist so countdown stays live
  useEffect(() => {
    if (!hasPendingBookings) return
    const timer = setInterval(() => setNowMs(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [hasPendingBookings])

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
    onSuccess: () => toast.success("Receipt sent to your email"),
    onError: () => toast.error("Failed to email receipt"),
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
      toast.success("Invoice downloaded")
    } catch {
      toast.error("Failed to download invoice")
    } finally {
      setDownloadingId(null)
    }
  }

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
        if (b.paymentStatus === "PENDING") pending++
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

    return normalizedBookings.filter((b) => {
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
      const stopNames = getOrderedStops(b.trip)
        .map((s) => s.stop?.name || "")
        .join(" ")
        .toLowerCase()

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
      <div className="container mx-auto max-w-md space-y-4 px-4 py-20 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
          <Ticket className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold">Sign in to view bookings</h2>
        <p className="text-sm text-muted-foreground">
          Access your upcoming trips, boarding passes, and tax invoices.
        </p>
        <Button
          onClick={() =>
            navigate(`/login?redirect=${encodeURIComponent("/my-bookings")}`)
          }
          className="rounded-xl font-semibold"
        >
          Log in
        </Button>
      </div>
    )
  }

  const getStatusClass = (status: string) => {
    switch (status) {
      case "PENDING":
        return "border-amber-500/35 bg-amber-500/12 text-warning"
      case "PAID":
        return "border-emerald-500/35 bg-emerald-500/12 text-success"
      case "FAILED":
        return "border-destructive/35 bg-destructive/12 text-destructive-ink"
      default:
        return "border-border bg-secondary text-muted-foreground"
    }
  }

  const upcomingBookings = filteredBookings.filter(
    (b) => b.trip?.status !== "COMPLETED" && b.trip?.status !== "CANCELLED"
  )

  const pastBookings = filteredBookings.filter(
    (b) => b.trip?.status === "COMPLETED" || b.trip?.status === "CANCELLED"
  )

  const filterTabs: { id: BookingFilter; label: string }[] = [
    { id: "ALL", label: "All" },
    { id: "UPCOMING", label: "Upcoming" },
    { id: "PENDING", label: "Pending hold" },
    { id: "PAST", label: "Past" },
  ]

  const renderBookingCard = (booking: BookingRecord) => {
    const isEligibleForReceipt =
      booking.paymentStatus === "PAID" || booking.trip?.status === "COMPLETED"
    const seatPricing = resolveSeatPricing(
      booking.seat,
      booking.seat?.seatNumber || 1
    )
    const isPending = booking.paymentStatus === "PENDING"
    const createdMs = booking.createdAt
      ? new Date(booking.createdAt).getTime()
      : nowMs
    const bookingAgeMs = nowMs - createdMs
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
        className="card-luxe overflow-hidden rounded-2xl transition-shadow duration-150 hover:shadow-md"
      >
        <div className="md:flex">
          {/* Seat Stub */}
          <div className="flex shrink-0 flex-col items-center justify-center border-b border-dashed border-border bg-secondary/45 p-5 md:w-44 md:border-b-0 md:border-r">
            <div className="text-center">
              <div className="text-xs font-medium text-muted-foreground">
                Seat
              </div>
              <div className="font-mono text-4xl font-extrabold tabular-nums text-primary-ink">
                {booking.seat?.seatNumber ?? "—"}
              </div>
              <div className="mt-1.5 max-w-[140px] truncate rounded-full border border-border bg-card px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {seatPricing.name}
              </div>
              <div className="mt-1 font-mono text-sm font-bold tabular-nums text-foreground">
                ₹{seatPricing.price}
              </div>
            </div>
          </div>

          {/* Details */}
          <div className="flex min-w-0 flex-1 flex-col justify-between p-5 sm:p-6">
            <div>
              <div className="mb-2 flex items-start justify-between gap-3">
                <h3 className="min-w-0 break-words text-lg font-bold text-foreground sm:text-xl">
                  {booking.trip?.route?.name || "Express route"}
                </h3>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {isHoldExpired ? (
                    <Badge
                      variant="outline"
                      className="flex items-center gap-1 whitespace-nowrap border-destructive/35 bg-destructive/12 text-xs font-semibold text-destructive-ink"
                    >
                      <AlertCircle className="h-3 w-3" />
                      Expired
                    </Badge>
                  ) : isPending ? (
                    <Badge
                      variant="outline"
                      className="flex items-center gap-1 whitespace-nowrap border-amber-500/35 bg-amber-500/12 text-xs font-semibold tabular-nums text-warning"
                    >
                      <Clock className="h-3 w-3" />
                      Held ({remainingHoldMinutes}m left)
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className={cn(
                        "whitespace-nowrap text-xs font-semibold",
                        getStatusClass(booking.paymentStatus)
                      )}
                    >
                      {booking.paymentStatus}
                    </Badge>
                  )}
                  {booking.trip?.status === "COMPLETED" && (
                    <Badge variant="secondary" className="text-xs">
                      Completed
                    </Badge>
                  )}
                  {booking.trip?.status === "CANCELLED" && (
                    <Badge variant="destructive" className="text-xs">
                      Cancelled
                    </Badge>
                  )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="flex min-w-0 items-start gap-2">
                  <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">
                      Departure
                    </p>
                    <p className="font-mono text-xs font-semibold tabular-nums text-foreground sm:text-sm">
                      {depDate && !Number.isNaN(depDate.getTime())
                        ? depDate.toLocaleString()
                        : "Schedule TBA"}
                    </p>
                  </div>
                </div>
                <div className="flex min-w-0 items-start gap-2">
                  <Bus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">
                      Coach
                    </p>
                    <p className="truncate font-mono text-xs font-semibold text-foreground sm:text-sm">
                      {booking.trip?.bus?.number || "Coach TBA"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="break-all font-mono text-xs text-muted-foreground tabular-nums">
                ID: {booking.id}
              </div>

              <div className="flex flex-wrap gap-2">
                {isHoldExpired ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl border-destructive/35 text-destructive-ink hover:bg-destructive/10"
                    onClick={() => navigate(`/booking/${booking.tripId}`)}
                  >
                    Rebook
                  </Button>
                ) : isPending ? (
                  <Button
                    size="sm"
                    className="rounded-xl font-semibold"
                    onClick={() => navigate(`/payment?tripId=${booking.tripId}`)}
                  >
                    Pay now
                  </Button>
                ) : null}

                {isEligibleForReceipt && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-xl border-primary/25 text-primary-ink hover:bg-primary/8"
                      onClick={() => void handleDownloadReceipt(booking.id)}
                      disabled={downloadingId === booking.id}
                    >
                      {downloadingId === booking.id ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Invoice
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                      onClick={() => emailReceiptMutation.mutate(booking.id)}
                      disabled={
                        emailReceiptMutation.isPending &&
                        emailReceiptMutation.variables === booking.id
                      }
                    >
                      {emailReceiptMutation.isPending &&
                      emailReceiptMutation.variables === booking.id ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Mail className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Email receipt
                    </Button>
                  </>
                )}

                {booking.paymentStatus === "PAID" && (
                  <Button
                    size="sm"
                    className="rounded-xl font-semibold"
                    onClick={() => setBoardingPassTarget(booking)}
                  >
                    <Ticket className="mr-1.5 h-3.5 w-3.5" />
                    Boarding pass
                  </Button>
                )}

                {booking.paymentStatus === "PAID" &&
                  booking.trip?.status !== "COMPLETED" &&
                  booking.trip?.status !== "CANCELLED" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-xl border-primary/25 text-primary-ink hover:bg-primary/8"
                      onClick={() =>
                        navigate(`/track?tripId=${booking.tripId}`)
                      }
                    >
                      <Map className="mr-1.5 h-3.5 w-3.5" />
                      Live track
                    </Button>
                  )}

                {booking.trip?.status !== "COMPLETED" &&
                  booking.trip?.status !== "CANCELLED" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-xl text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink"
                      onClick={() => setCancelTarget(booking)}
                      disabled={cancelMutation.isPending}
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Cancel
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
    <div className="container mx-auto max-w-4xl px-4 py-7 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          My bookings
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your upcoming trips, boarding passes, and invoices.
        </p>
      </div>

      {/* Filter Tabs + Search */}
      {!isLoading && !isError && normalizedBookings.length > 0 && (
        <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <LayoutGroup id="bookings-filter-group">
            <div
              role="tablist"
              aria-label="Filter bookings"
              className="flex flex-wrap gap-1 self-start rounded-xl border border-border bg-secondary/70 p-1"
            >
              {filterTabs.map((tab) => {
                const isActive = filter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setFilter(tab.id)}
                    className={cn(
                      "btn-tactile relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                      isActive
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="bookings-filter-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-lg border border-border bg-card shadow-2xs"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                    <span className="relative z-10 rounded-full bg-secondary px-1.5 font-mono text-xs tabular-nums text-muted-foreground">
                      {counts[tab.id]}
                    </span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search route, ID, or seat..."
              aria-label="Search bookings"
              className="h-10 rounded-xl bg-card pl-9 pr-8"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Results */}
      <div className="space-y-4">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="rounded-2xl">
              <CardContent className="p-6">
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          ))
        ) : isError ? (
          <Card className="border-destructive/35 rounded-2xl">
            <CardContent className="flex flex-col items-center space-y-3 p-10 text-center">
              <AlertCircle className="h-10 w-10 text-destructive-ink" />
              <h3 className="text-lg font-bold">Failed to load bookings</h3>
              <p className="max-w-sm text-sm text-muted-foreground">
                Could not retrieve your trips right now. Check your connection
                and retry.
              </p>
              <Button onClick={() => void refetch()} className="gap-2 rounded-xl">
                <RotateCcw className="h-4 w-4" />
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : normalizedBookings.length === 0 ? (
          <Card className="rounded-2xl border border-dashed border-border bg-secondary/20">
            <CardContent className="flex flex-col items-center p-12 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-secondary">
                <Ticket className="h-7 w-7 text-muted-foreground" />
              </div>
              <h3 className="mb-1.5 text-lg font-bold">No bookings yet</h3>
              <p className="mb-6 text-sm text-muted-foreground">
                You haven&apos;t booked any trips yet.
              </p>
              <Button onClick={() => navigate("/")} className="rounded-xl">
                Book a ticket
              </Button>
            </CardContent>
          </Card>
        ) : filteredBookings.length === 0 ? (
          <Card className="rounded-2xl border border-dashed border-border bg-secondary/20">
            <CardContent className="flex flex-col items-center space-y-3 p-10 text-center">
              <Search className="h-7 w-7 text-muted-foreground" />
              <h3 className="text-lg font-bold">No bookings match</h3>
              <p className="text-sm text-muted-foreground">
                Try clearing your search or switching tabs.
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  setFilter("ALL")
                  setSearchQuery("")
                }}
                className="rounded-xl"
              >
                Reset filters
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {upcomingBookings.length > 0 && (
              <div className="mb-8">
                <h2 className="mb-3.5 flex items-center gap-2 text-lg font-bold text-foreground">
                  <Calendar className="h-4.5 w-4.5 text-primary-ink" />
                  {filter === "PENDING" ? "Pending holds" : "Upcoming trips"}
                </h2>
                <div className="space-y-4">
                  {upcomingBookings.map(renderBookingCard)}
                </div>
              </div>
            )}

            {pastBookings.length > 0 && (
              <div>
                <h2 className="mb-3.5 flex items-center gap-2 text-lg font-bold text-muted-foreground">
                  <Map className="h-4.5 w-4.5" />
                  Past history
                </h2>
                <div className="space-y-4">
                  {pastBookings.map(renderBookingCard)}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Accessible Cancel Confirmation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!cancelMutation.isPending) setCancelTarget(null)
        }}
        labelledBy="cancel-modal-title"
        disableClose={cancelMutation.isPending}
      >
        {cancelTarget && (
          <Card className="overflow-hidden rounded-2xl border border-destructive/30 bg-card shadow-2xl">
            <div className="space-y-4 p-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-destructive/12 text-destructive-ink">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3
                  id="cancel-modal-title"
                  className="text-lg font-bold text-foreground"
                >
                  Cancel ticket reservation
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Cancel your reservation for{" "}
                  <strong className="text-foreground">
                    Seat {cancelTarget.seat?.seatNumber}
                  </strong>{" "}
                  on{" "}
                  <strong className="text-foreground">
                    {cancelTarget.trip?.route?.name}
                  </strong>
                  ?
                </p>
                <div className="mt-3 rounded-xl border border-border bg-secondary/45 p-3 text-xs text-muted-foreground">
                  This seat will be immediately released back to inventory.
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="outline"
                  onClick={() => setCancelTarget(null)}
                  className="rounded-xl"
                  disabled={cancelMutation.isPending}
                >
                  Keep ticket
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    cancelMutation.mutate(cancelTarget.id, {
                      onSettled: () => setCancelTarget(null),
                    })
                  }}
                  disabled={cancelMutation.isPending}
                  className="rounded-xl font-semibold"
                >
                  {cancelMutation.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  {cancelMutation.isPending
                    ? "Cancelling..."
                    : "Confirm cancellation"}
                </Button>
              </div>
            </div>
          </Card>
        )}
      </Modal>

      {/* Accessible Digital Boarding Pass Modal (uses #buzo-printable-pass in src/index.css) */}
      <Modal
        open={Boolean(boardingPassTarget)}
        onClose={() => setBoardingPassTarget(null)}
        labelledBy="boarding-pass-title"
        backdropClassName="bg-black/75 backdrop-blur-sm"
        contentClassName="max-w-md space-y-3 my-6"
      >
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
            const orderedStops = getOrderedStops(boardingPassTarget.trip)
            const intermediateCount = Math.max(0, orderedStops.length - 2)
            const stopSummary =
              orderedStops.length === 0
                ? "Scheduled"
                : intermediateCount === 0
                  ? "Non-stop"
                  : `${intermediateCount} stop${intermediateCount === 1 ? "" : "s"}`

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
                  ? "Upper deck"
                  : "Lower deck"
                : "Main deck"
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
              <>
                <div
                  id="buzo-printable-pass"
                  className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl"
                >
                  {/* Header Banner */}
                  <div className="flex items-center justify-between gap-2 bg-primary p-5 text-primary-foreground">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
                        <Bus className="h-5 w-5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <h3
                          id="boarding-pass-title"
                          className="truncate text-base font-extrabold leading-tight tracking-tight"
                        >
                          Buzo
                        </h3>
                        <p className="truncate text-xs text-primary-foreground/85">
                          Digital boarding pass
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">
                        {targetPricing.tier.startsWith("PREMIUM")
                          ? "Premium"
                          : "Standard"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setBoardingPassTarget(null)}
                        aria-label="Close boarding pass"
                        className="btn-tactile rounded-full bg-white/10 p-1.5 text-white hover:bg-white/25 print:hidden cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Journey Waypoints */}
                  <div className="border-b border-dashed border-border bg-secondary/25 p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <span className="block text-xs text-muted-foreground">
                          Origin
                        </span>
                        <h4
                          className="mt-0.5 truncate text-lg font-bold text-foreground"
                          title={origin}
                        >
                          {origin}
                        </h4>
                        <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-primary-ink">
                          {depTime && !Number.isNaN(depTime.getTime())
                            ? depTime.toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "TBA"}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-center px-1">
                        <div className="mb-1 flex h-8 w-8 items-center justify-center rounded-full bg-primary/12 text-primary-ink">
                          <ArrowRight className="h-4 w-4" />
                        </div>
                        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">
                          {stopSummary}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 text-right">
                        <span className="block text-xs text-muted-foreground">
                          Destination
                        </span>
                        <h4
                          className="mt-0.5 truncate text-lg font-bold text-foreground"
                          title={destination}
                        >
                          {destination}
                        </h4>
                        <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-muted-foreground">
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

                  {/* Ticket Details Grid (no hardcoded Bay 04) */}
                  <div className="grid grid-cols-2 gap-4 border-b border-border p-5 text-xs sm:grid-cols-3">
                    <div className="min-w-0">
                      <span className="block text-muted-foreground">
                        Passenger
                      </span>
                      <span className="mt-0.5 block truncate text-sm font-bold text-foreground">
                        {user?.name || "Passenger"}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="block text-muted-foreground">Seat</span>
                      <span className="mt-0.5 block font-mono text-sm font-bold tabular-nums text-primary-ink">
                        {boardingPassTarget.seat?.seatNumber ?? "—"}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="block text-muted-foreground">Deck</span>
                      <span className="mt-0.5 block truncate text-sm font-bold text-foreground">
                        {deckLayout}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="block text-muted-foreground">Coach</span>
                      <span className="mt-0.5 block truncate font-mono text-sm font-bold text-foreground">
                        {boardingPassTarget.trip?.bus?.number || "TBA"}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <span className="block text-muted-foreground">Date</span>
                      <span className="mt-0.5 block font-mono text-xs font-bold tabular-nums text-foreground">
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
                      <span className="block text-muted-foreground">Stops</span>
                      <span className="mt-0.5 block text-sm font-bold text-foreground">
                        {orderedStops.length > 0 ? orderedStops.length : "—"}
                      </span>
                    </div>
                  </div>

                  {/* QR Code & Barcode */}
                  <div className="flex flex-col items-center space-y-4 bg-secondary/25 p-5 text-center">
                    <div className="rounded-xl border border-border bg-white p-3">
                      <QRCodeSVG
                        value={qrPayload}
                        size={128}
                        level="M"
                        bgColor="#ffffff"
                        fgColor="#0f172a"
                      />
                    </div>

                    <div className="w-full max-w-[260px] space-y-1.5">
                      <div
                        className="flex h-8 items-center justify-center gap-[2px] overflow-hidden opacity-90"
                        aria-hidden="true"
                      >
                        {barcodeWidths.map((barWidth, i) => (
                          <div
                            key={i}
                            style={{ width: `${barWidth}px` }}
                            className="h-full shrink-0 bg-foreground print:bg-black"
                          />
                        ))}
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums tracking-wider text-muted-foreground">
                        {passRef} · Paid
                      </div>
                      <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" />
                        Show this pass when boarding
                      </p>
                    </div>
                  </div>
                </div>

                {/* Actions (hidden on print) */}
                <div className="flex items-center gap-2 print:hidden">
                  <Button
                    variant="outline"
                    onClick={() => window.print()}
                    className="h-11 flex-1 rounded-xl bg-card text-xs font-semibold"
                  >
                    <Printer className="mr-1.5 h-4 w-4 text-primary-ink" />
                    Print / save
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      const targetTripId = boardingPassTarget.tripId
                      setBoardingPassTarget(null)
                      navigate(`/track?tripId=${targetTripId}`)
                    }}
                    className="h-11 flex-1 rounded-xl bg-card text-xs font-semibold"
                  >
                    <Map className="mr-1.5 h-4 w-4 text-primary-ink" />
                    Track coach
                  </Button>
                  <Button
                    onClick={() => setBoardingPassTarget(null)}
                    className="h-11 rounded-xl px-5 text-xs font-semibold"
                  >
                    Close
                  </Button>
                </div>
              </>
            )
          })()}
      </Modal>
    </div>
  )
}
