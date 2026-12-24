import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Search, CreditCard, Ban, Clock } from "lucide-react"

import { bookingsApi } from "@/api/bookings"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { QueryErrorState } from "@/components/ui/query-error-state"
import { StatusBadge } from "@/components/status-badge"
import { getSeatFareBreakdown } from "@/lib/fare"

interface BookingRecord {
  id: string
  paymentStatus?: string
  passenger?: { name?: string; email?: string }
  seat?: { seatNumber?: number | string }
  trip?: {
    departureTime?: string
    route?: { name?: string }
  }
}

const STATUS_FILTERS = ["ALL", "PAID", "PENDING", "REFUNDED", "FAILED"] as const
type BookingFilter = (typeof STATUS_FILTERS)[number]

function isBookingFilter(value: string | null): value is BookingFilter {
  return value !== null && (STATUS_FILTERS as readonly string[]).includes(value)
}

export function BookingsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [bookingToCancel, setBookingToCancel] = useState<BookingRecord | null>(
    null
  )

  const search = searchParams.get("q") ?? ""
  const rawStatus = searchParams.get("status")?.toUpperCase() ?? null
  const statusFilter: BookingFilter = isBookingFilter(rawStatus)
    ? rawStatus
    : "ALL"

  const updateParams = (next: { q?: string; status?: BookingFilter }) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        if (next.q !== undefined) {
          if (next.q) params.set("q", next.q)
          else params.delete("q")
        }
        if (next.status !== undefined) {
          if (next.status === "ALL") params.delete("status")
          else params.set("status", next.status)
        }
        return params
      },
      { replace: true }
    )
  }

  const {
    data: bookings,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<BookingRecord[]>({
    queryKey: ["bookings"],
    queryFn: bookingsApi.getAll,
  })

  const cancelMutation = useMutation({
    mutationFn: (id: string) => bookingsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bookings"] })
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      setBookingToCancel(null)
      toast.success("Booking cancelled and seat released")
    },
    onError: () => {
      toast.error("Failed to cancel booking")
    },
  })

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: bookings?.length ?? 0,
      PAID: 0,
      PENDING: 0,
      REFUNDED: 0,
      FAILED: 0,
    }
    for (const b of bookings ?? []) {
      const s = b.paymentStatus
      if (s && s in counts) counts[s] += 1
    }
    return counts
  }, [bookings])

  const filteredBookings = useMemo(() => {
    if (!bookings) return []
    const query = search.toLowerCase().trim()
    return bookings.filter((b) => {
      const matchesStatus =
        statusFilter === "ALL" || b.paymentStatus === statusFilter
      if (!query) return matchesStatus

      const idMatch = b.id?.toLowerCase().includes(query)
      const nameMatch = b.passenger?.name?.toLowerCase().includes(query)
      const emailMatch = b.passenger?.email?.toLowerCase().includes(query)
      const routeMatch = b.trip?.route?.name?.toLowerCase().includes(query)
      const seatMatch = b.seat?.seatNumber?.toString().includes(query)

      return (
        matchesStatus &&
        Boolean(idMatch || nameMatch || emailMatch || routeMatch || seatMatch)
      )
    })
  }, [bookings, search, statusFilter])

  const totalPaidSummary = useMemo(() => {
    const paid = (bookings ?? []).filter((b) => b.paymentStatus === "PAID")
    return paid.reduce(
      (acc, b) => {
        const fare = getSeatFareBreakdown(b.seat?.seatNumber)
        acc.count += 1
        acc.base += fare.baseFare
        acc.fees += fare.statutoryFee
        acc.total += fare.totalFare
        return acc
      },
      { count: 0, base: 0, fees: 0, total: 0 }
    )
  }, [bookings])

  const filteredPaidSummary = useMemo(() => {
    const paid = filteredBookings.filter((b) => b.paymentStatus === "PAID")
    return paid.reduce(
      (acc, b) => {
        const fare = getSeatFareBreakdown(b.seat?.seatNumber)
        acc.count += 1
        acc.total += fare.totalFare
        return acc
      },
      { count: 0, total: 0 }
    )
  }, [filteredBookings])

  const hasActiveFilter = search.trim().length > 0 || statusFilter !== "ALL"

  const bookingToCancelFare = bookingToCancel
    ? getSeatFareBreakdown(bookingToCancel.seat?.seatNumber)
    : null

  return (
    <div className="space-y-4">
      {/* Compact Toolbar: Filter Summary + Search + Status Pills */}
      <div className="flex flex-col gap-3 p-3 rounded-xl card-linear">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search passenger, seat, route or ID..."
              value={search}
              onChange={(e) => updateParams({ q: e.target.value })}
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <Badge
              variant="outline"
              className="bg-success/12 text-success border-success/25 px-2.5 py-1 text-xs font-semibold"
            >
              <CreditCard className="w-3.5 h-3.5 mr-1.5 shrink-0" />
              {hasActiveFilter ? (
                <span>
                  Filtered: ₹{filteredPaidSummary.total.toLocaleString("en-IN")}{" "}
                  <span className="opacity-75">
                    / ₹{totalPaidSummary.total.toLocaleString("en-IN")} total
                  </span>
                </span>
              ) : (
                <span>
                  ₹{totalPaidSummary.total.toLocaleString("en-IN")} settled (
                  {totalPaidSummary.count})
                </span>
              )}
            </Badge>
            <span className="text-xs font-mono text-muted-foreground px-2 py-1 rounded-md bg-secondary border border-border">
              {filteredBookings.length}{" "}
              {filteredBookings.length === 1 ? "row" : "rows"}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => updateParams({ status })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums btn-tactile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  statusFilter === status
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground"
                }`}
              >
                {status}{" "}
                <span className="opacity-75 ml-0.5">
                  ({statusCounts[status] ?? 0})
                </span>
              </button>
            ))}
          </div>

          {!hasActiveFilter && totalPaidSummary.count > 0 && (
            <span className="text-xs font-mono text-muted-foreground tabular-nums">
              ₹{totalPaidSummary.base.toLocaleString("en-IN")} fare + ₹
              {totalPaidSummary.fees.toLocaleString("en-IN")} fee
            </span>
          )}
        </div>
      </div>

      {isError ? (
        <QueryErrorState
          title="Unable to load reservations"
          description="Could not fetch passenger bookings from the server."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : (
        <div className="rounded-xl card-linear overflow-hidden tabular-nums">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent border-b border-border bg-secondary/40">
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Booking ID
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Passenger
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Route & Date
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Seat & Tier
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Fare Breakdown
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Settlement
                  </TableHead>
                  <TableHead className="text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        <Skeleton className="h-4 w-[90px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[130px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[150px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[90px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[80px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-6 w-[80px] rounded-full" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Skeleton className="h-9 w-20 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredBookings.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="h-32 text-center text-muted-foreground"
                    >
                      <div className="flex flex-col items-center justify-center space-y-1">
                        <CreditCard className="h-7 w-7 text-muted-foreground/60 mb-1" />
                        <p className="text-sm font-medium text-foreground">
                          No reservations match your filter
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Try clearing your search query or switching status filters.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredBookings.map((booking) => {
                    const fare = getSeatFareBreakdown(booking.seat?.seatNumber)
                    const shortId = booking.id ? booking.id.slice(0, 8) : "—"

                    return (
                      <TableRow
                        key={booking.id}
                        className="row-hover-subtle border-b border-border/60 transition-colors"
                      >
                        <TableCell className="font-mono text-xs font-medium text-muted-foreground whitespace-nowrap">
                          #{shortId}
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          <div
                            className="font-semibold text-foreground text-sm truncate"
                            title={booking.passenger?.name || "Passenger"}
                          >
                            {booking.passenger?.name || "Passenger"}
                          </div>
                          <div
                            className="text-xs text-muted-foreground truncate"
                            title={booking.passenger?.email || "No email"}
                          >
                            {booking.passenger?.email || "No email"}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          <div
                            className="text-sm font-medium text-foreground truncate"
                            title={booking.trip?.route?.name || "Transit Route"}
                          >
                            {booking.trip?.route?.name || "Transit Route"}
                          </div>
                          <div className="text-muted-foreground text-xs flex items-center gap-1 whitespace-nowrap">
                            <Clock className="w-3 h-3 text-muted-foreground shrink-0" />
                            {booking.trip?.departureTime
                              ? new Date(
                                  booking.trip.departureTime
                                ).toLocaleDateString("en-IN", {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "Scheduled"}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="font-mono font-bold text-foreground">
                              Seat {booking.seat?.seatNumber ?? "—"}
                            </span>
                            {fare.isPremium && (
                              <span className="px-1.5 py-0.5 rounded text-xs font-bold leading-none bg-warning/15 text-warning border border-warning/30 whitespace-nowrap">
                                VIP
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground whitespace-nowrap">
                            {fare.tierLabel}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="font-semibold text-sm text-foreground">
                            ₹{fare.totalFare}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            ₹{fare.baseFare} + ₹{fare.statutoryFee} fee
                          </div>
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            status={booking.paymentStatus || "PENDING"}
                            showIcon
                          />
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Cancel reservation and release seat"
                            className="h-9 px-3 text-xs font-semibold text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink btn-tactile"
                            disabled={cancelMutation.isPending}
                            onClick={() => setBookingToCancel(booking)}
                          >
                            <Ban className="w-3.5 h-3.5 mr-1.5" /> Cancel
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(bookingToCancel)}
        onOpenChange={(open) => {
          if (!open) setBookingToCancel(null)
        }}
        variant="destructive"
        title="Cancel Passenger Reservation"
        description={
          bookingToCancel ? (
            <span>
              Cancel booking{" "}
              <strong className="font-mono text-foreground">
                #{bookingToCancel.id ? bookingToCancel.id.slice(0, 8) : "—"}
              </strong>{" "}
              for{" "}
              <strong className="text-foreground">
                {bookingToCancel.passenger?.name || "this passenger"}
              </strong>{" "}
              on Seat{" "}
              <strong className="font-mono text-foreground">
                {bookingToCancel.seat?.seatNumber ?? "—"}
              </strong>{" "}
              (₹{bookingToCancelFare?.totalFare ?? 0})? The seat will be released
              immediately for rebooking.
            </span>
          ) : null
        }
        confirmLabel="Cancel & Release Seat"
        isPending={cancelMutation.isPending}
        onConfirm={() => {
          if (bookingToCancel) {
            cancelMutation.mutate(bookingToCancel.id)
          }
        }}
      />
    </div>
  )
}
