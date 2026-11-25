import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Search,
  CreditCard,
  Ban,
  CheckCircle2,
  Clock,
  AlertCircle,
  RotateCcw,
} from "lucide-react";

import { bookingsApi } from "@/api/bookings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getSeatFareBreakdown } from "@/lib/fare";

const STATUS_FILTERS = ["ALL", "PAID", "PENDING", "REFUNDED", "FAILED"] as const;

export function BookingsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [bookingToCancel, setBookingToCancel] = useState<any | null>(null);

  const { data: bookings, isLoading } = useQuery({
    queryKey: ["bookings"],
    queryFn: bookingsApi.getAll,
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => bookingsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bookings"] });
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      setBookingToCancel(null);
      toast.success("Booking cancelled and seat released");
    },
    onError: () => {
      toast.error("Failed to cancel booking");
    },
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PENDING":
        return (
          <Badge
            variant="outline"
            className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-xs inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Clock className="w-3 h-3 shrink-0" /> PENDING
          </Badge>
        );
      case "PAID":
        return (
          <Badge
            variant="outline"
            className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-xs inline-flex items-center gap-1 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3 h-3 shrink-0" /> PAID
          </Badge>
        );
      case "REFUNDED":
        return (
          <Badge
            variant="outline"
            className="bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20 text-xs inline-flex items-center gap-1 whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3 shrink-0" /> REFUNDED
          </Badge>
        );
      case "FAILED":
      case "CANCELLED":
        return (
          <Badge
            variant="destructive"
            className="text-xs inline-flex items-center gap-1 whitespace-nowrap"
          >
            <AlertCircle className="w-3 h-3 shrink-0" /> {status}
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-xs whitespace-nowrap">
            {status}
          </Badge>
        );
    }
  };

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: bookings?.length || 0,
      PAID: 0,
      PENDING: 0,
      REFUNDED: 0,
      FAILED: 0,
    };
    (bookings || []).forEach((b: any) => {
      const s = b.paymentStatus;
      if (s && s in counts) {
        counts[s] += 1;
      }
    });
    return counts;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    if (!bookings) return [];
    return bookings.filter((b: any) => {
      const matchesStatus =
        statusFilter === "ALL" || b.paymentStatus === statusFilter;
      const query = search.toLowerCase().trim();
      if (!query) return matchesStatus;

      const idMatch = b.id?.toLowerCase().includes(query);
      const nameMatch = b.passenger?.name?.toLowerCase().includes(query);
      const emailMatch = b.passenger?.email?.toLowerCase().includes(query);
      const routeMatch = b.trip?.route?.name?.toLowerCase().includes(query);
      const seatMatch = b.seat?.seatNumber?.toString().includes(query);

      return (
        matchesStatus &&
        Boolean(idMatch || nameMatch || emailMatch || routeMatch || seatMatch)
      );
    });
  }, [bookings, search, statusFilter]);

  const revenueSummary = useMemo(() => {
    const paid = (bookings || []).filter(
      (b: any) => b.paymentStatus === "PAID"
    );
    return paid.reduce(
      (acc: { count: number; base: number; fees: number; total: number }, b: any) => {
        const fare = getSeatFareBreakdown(b.seat?.seatNumber);
        acc.count += 1;
        acc.base += fare.baseFare;
        acc.fees += fare.statutoryFee;
        acc.total += fare.totalFare;
        return acc;
      },
      { count: 0, base: 0, fees: 0, total: 0 }
    );
  }, [bookings]);

  const bookingToCancelFare = bookingToCancel
    ? getSeatFareBreakdown(bookingToCancel.seat?.seatNumber)
    : null;

  return (
    <div className="space-y-6">
      {/* Header with Title & Accurate Settlement Stats */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-foreground">
            Passenger Reservations
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Audit confirmed passenger tickets, seat tiers, and transaction settlements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 px-3 py-1.5 text-xs font-semibold tabular-nums"
          >
            <CreditCard className="w-3.5 h-3.5 mr-1.5 shrink-0" />
            ₹{revenueSummary.total.toLocaleString("en-IN")} Settled ({revenueSummary.count}{" "}
            {revenueSummary.count === 1 ? "ticket" : "tickets"})
          </Badge>
          {revenueSummary.count > 0 && (
            <span className="text-[11px] font-mono text-muted-foreground tabular-nums px-2 py-1 rounded-md bg-secondary/60 border border-border/60">
              ₹{revenueSummary.base.toLocaleString("en-IN")} fare + ₹
              {revenueSummary.fees.toLocaleString("en-IN")} fee
            </span>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border/60">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search passenger, seat, route or ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-xs bg-background/80"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                statusFilter === status
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-secondary/60 hover:bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {status}{" "}
              <span className="opacity-75 ml-0.5">({statusCounts[status] ?? 0})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Bookings Table */}
      <div className="rounded-xl card-linear overflow-hidden shadow-xs tabular-nums">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent border-b border-border/60 bg-secondary/30">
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
                      <Skeleton className="h-8 w-16 ml-auto" />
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
                      <CreditCard className="h-8 w-8 text-muted-foreground/50 mb-1" />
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
                filteredBookings.map((booking: any) => {
                  const fare = getSeatFareBreakdown(booking.seat?.seatNumber);

                  return (
                    <TableRow
                      key={booking.id}
                      className="hover:bg-secondary/40 border-b border-border/40 transition-colors"
                    >
                      <TableCell className="font-mono text-xs font-medium text-muted-foreground whitespace-nowrap">
                        #{booking.id.substring(0, 8)}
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
                            ? new Date(booking.trip.departureTime).toLocaleDateString(
                                "en-IN",
                                {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }
                              )
                            : "Scheduled"}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span className="font-mono font-bold text-foreground">
                            Seat {booking.seat?.seatNumber ?? "—"}
                          </span>
                          {fare.isPremium && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 whitespace-nowrap">
                              PREMIUM
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground whitespace-nowrap">
                          {fare.tierLabel}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="font-semibold text-sm text-foreground">
                          ₹{fare.totalFare}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          ₹{fare.baseFare} + ₹{fare.statutoryFee} fee
                        </div>
                      </TableCell>
                      <TableCell>{getStatusBadge(booking.paymentStatus)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                          disabled={cancelMutation.isPending}
                          onClick={() => setBookingToCancel(booking)}
                        >
                          <Ban className="w-3.5 h-3.5 mr-1" /> Cancel
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(bookingToCancel)}
        onOpenChange={(open) => {
          if (!open) setBookingToCancel(null);
        }}
        variant="destructive"
        title="Cancel Passenger Reservation"
        description={
          bookingToCancel ? (
            <span>
              Cancel booking{" "}
              <strong className="font-mono text-foreground">
                #{bookingToCancel.id.slice(0, 8)}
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
            cancelMutation.mutate(bookingToCancel.id);
          }
        }}
      />
    </div>
  );
}
