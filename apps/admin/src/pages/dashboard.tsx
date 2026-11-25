import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import {
  Bus,
  MapPin,
  Route as RouteIcon,
  Users,
  CreditCard,
  TrendingUp,
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Sparkles,
  BarChart3,
} from "lucide-react";

import { stopsApi } from "@/api/stops";
import { routesApi } from "@/api/routes";
import { busesApi } from "@/api/buses";
import { driversApi } from "@/api/drivers";
import { tripsApi } from "@/api/trips";
import { bookingsApi } from "@/api/bookings";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getSeatFareBreakdown } from "@/lib/fare";
import { cn } from "@/lib/utils";

function StatCard({
  title,
  value,
  icon: Icon,
  subtitle,
  isLoading,
}: {
  title: string;
  value?: number | string;
  icon: typeof Bus;
  subtitle?: string;
  isLoading: boolean;
}) {
  return (
    <Card className="border-border/60 hover:border-primary/40 transition-colors">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
          <Icon className="h-4 w-4" />
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-8 w-[84px]" />
        ) : (
          <div>
            <div className="text-2xl font-bold tracking-tight kpi-metric">
              {value ?? 0}
            </div>
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                {subtitle}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface RouteAnalyticsRow {
  routeId: string;
  routeName: string;
  revenue: number;
  baseRevenue: number;
  feeRevenue: number;
  paidTickets: number;
  tripCount: number;
  bookedSeats: number;
  reservedSeats: number;
  totalCapacity: number;
  occupancyPct: number;
}

const TRIP_STATUS_META = [
  {
    key: "IN_PROGRESS",
    label: "In Progress",
    colorClass: "bg-emerald-500",
    dotClass: "bg-emerald-500",
  },
  {
    key: "BOARDING",
    label: "Boarding",
    colorClass: "bg-amber-500",
    dotClass: "bg-amber-500",
  },
  {
    key: "SCHEDULED",
    label: "Scheduled",
    colorClass: "bg-blue-500",
    dotClass: "bg-blue-500",
  },
  {
    key: "COMPLETED",
    label: "Completed",
    colorClass: "bg-slate-400 dark:bg-slate-500",
    dotClass: "bg-slate-400 dark:bg-slate-500",
  },
  {
    key: "CANCELLED",
    label: "Cancelled",
    colorClass: "bg-red-500",
    dotClass: "bg-red-500",
  },
] as const;

export function DashboardPage() {
  const navigate = useNavigate();
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null);

  const { data: stops } = useQuery({
    queryKey: ["stops"],
    queryFn: stopsApi.getAll,
  });

  const { data: routes, isLoading: routesLoading } = useQuery({
    queryKey: ["routes"],
    queryFn: routesApi.getAll,
  });

  const { data: buses, isLoading: busesLoading } = useQuery({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  });

  const { data: drivers } = useQuery({
    queryKey: ["drivers"],
    queryFn: driversApi.getAll,
  });

  const { data: trips, isLoading: tripsLoading } = useQuery({
    queryKey: ["trips"],
    queryFn: tripsApi.getAll,
  });

  const { data: bookings, isLoading: bookingsLoading } = useQuery({
    queryKey: ["bookings"],
    queryFn: bookingsApi.getAll,
  });

  const paidBookings = useMemo(
    () => (bookings || []).filter((b: any) => b.paymentStatus === "PAID"),
    [bookings]
  );

  const pendingBookings = useMemo(
    () => (bookings || []).filter((b: any) => b.paymentStatus === "PENDING"),
    [bookings]
  );

  // Exact ticket revenue breakdown (tier fare + ₹25 statutory fee)
  const revenueStats = useMemo(() => {
    return paidBookings.reduce(
      (acc: { base: number; fees: number; total: number }, b: any) => {
        const fare = getSeatFareBreakdown(b.seat?.seatNumber);
        acc.base += fare.baseFare;
        acc.fees += fare.statutoryFee;
        acc.total += fare.totalFare;
        return acc;
      },
      { base: 0, fees: 0, total: 0 }
    );
  }, [paidBookings]);

  const tripCounts = useMemo(() => {
    const counts: Record<string, number> = {
      IN_PROGRESS: 0,
      BOARDING: 0,
      SCHEDULED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    (trips || []).forEach((t: any) => {
      if (t.status && t.status in counts) {
        counts[t.status] += 1;
      }
    });
    return counts;
  }, [trips]);

  const totalTripsCount = trips?.length || 0;
  const activeTripsCount = tripCounts.IN_PROGRESS;
  const upcomingTripsCount = tripCounts.SCHEDULED + tripCounts.BOARDING;

  // Fleet Occupancy & Revenue by Route
  const routeAnalytics = useMemo<RouteAnalyticsRow[]>(() => {
    const map = new Map<string, RouteAnalyticsRow>();

    const ensureRow = (routeId: string, routeName: string) => {
      let row = map.get(routeId);
      if (!row) {
        row = {
          routeId,
          routeName,
          revenue: 0,
          baseRevenue: 0,
          feeRevenue: 0,
          paidTickets: 0,
          tripCount: 0,
          bookedSeats: 0,
          reservedSeats: 0,
          totalCapacity: 0,
          occupancyPct: 0,
        };
        map.set(routeId, row);
      }
      return row;
    };

    (routes || []).forEach((r: any) => {
      ensureRow(r.id, r.name);
    });

    (trips || []).forEach((t: any) => {
      if (!t.routeId) return;
      const row = ensureRow(t.routeId, t.route?.name || "Express Line");
      if (t.status === "CANCELLED") return;

      row.tripCount += 1;
      const seats = Array.isArray(t.seats) ? t.seats : [];
      const capacity = seats.length > 0 ? seats.length : t.bus?.capacity || 0;
      const booked = seats.filter((s: any) => s.status === "BOOKED").length;
      const reserved = seats.filter((s: any) => s.status === "RESERVED").length;

      row.totalCapacity += capacity;
      row.bookedSeats += booked;
      row.reservedSeats += reserved;
    });

    paidBookings.forEach((b: any) => {
      const routeId = b.trip?.routeId || b.trip?.route?.id;
      if (!routeId) return;
      const row = ensureRow(routeId, b.trip?.route?.name || "Express Line");
      const fare = getSeatFareBreakdown(b.seat?.seatNumber);
      row.revenue += fare.totalFare;
      row.baseRevenue += fare.baseFare;
      row.feeRevenue += fare.statutoryFee;
      row.paidTickets += 1;
    });

    const rows = Array.from(map.values()).map((row) => ({
      ...row,
      occupancyPct:
        row.totalCapacity > 0
          ? Math.min(100, Math.round((row.bookedSeats / row.totalCapacity) * 100))
          : 0,
    }));

    return rows.sort(
      (a, b) => b.revenue - a.revenue || b.occupancyPct - a.occupancyPct
    );
  }, [routes, trips, paidBookings]);

  const maxRouteRevenue = useMemo(
    () => Math.max(1, ...routeAnalytics.map((r) => r.revenue)),
    [routeAnalytics]
  );

  const inspectedRoute = useMemo(() => {
    if (routeAnalytics.length === 0) return null;
    return (
      routeAnalytics.find((r) => r.routeId === hoveredRouteId) ||
      routeAnalytics[0]
    );
  }, [routeAnalytics, hoveredRouteId]);

  // Recent 6 bookings sorted newest first
  const recentBookings = useMemo(() => {
    if (!bookings) return [];
    return [...bookings]
      .sort(
        (a: any, b: any) =>
          new Date(b.createdAt || 0).getTime() -
          new Date(a.createdAt || 0).getTime()
      )
      .slice(0, 6);
  }, [bookings]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PAID":
        return (
          <Badge
            variant="outline"
            className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 text-[10px] whitespace-nowrap"
          >
            PAID
          </Badge>
        );
      case "PENDING":
        return (
          <Badge
            variant="outline"
            className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 text-[10px] whitespace-nowrap"
          >
            PENDING
          </Badge>
        );
      case "REFUNDED":
        return (
          <Badge
            variant="outline"
            className="bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20 text-[10px] whitespace-nowrap"
          >
            REFUNDED
          </Badge>
        );
      case "FAILED":
      case "CANCELLED":
        return (
          <Badge variant="destructive" className="text-[10px] whitespace-nowrap">
            {status}
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-[10px] whitespace-nowrap">
            {status}
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border border-primary/20">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary mb-1">
            <Sparkles className="w-3.5 h-3.5" /> Operations Command Center
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-foreground">
            Fleet & Reservation Overview
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            Monitor real-time transit schedules, seat-tier revenue, and fleet dispatch statuses.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Button
            onClick={() => navigate("/live-map")}
            className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-sm"
          >
            <Activity className="w-4 h-4 mr-2" /> Live Fleet Radar
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/trips")}
            className="border-border hover:bg-secondary font-medium"
          >
            Schedule Trip
          </Button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Gross Bookings Revenue"
          value={`₹${revenueStats.total.toLocaleString("en-IN")}`}
          icon={TrendingUp}
          subtitle={
            paidBookings.length > 0
              ? `${paidBookings.length} paid (₹${revenueStats.base.toLocaleString("en-IN")} + ₹${revenueStats.fees.toLocaleString("en-IN")} fee)`
              : "0 confirmed tickets"
          }
          isLoading={bookingsLoading}
        />
        <StatCard
          title="Active In-Transit Trips"
          value={activeTripsCount}
          icon={Activity}
          subtitle={`${upcomingTripsCount} scheduled / boarding`}
          isLoading={tripsLoading}
        />
        <StatCard
          title="Total Buses in Fleet"
          value={buses?.length}
          icon={Bus}
          subtitle={`${drivers?.length || 0} registered drivers`}
          isLoading={busesLoading}
        />
        <StatCard
          title="Total Bookings Made"
          value={bookings?.length}
          icon={CreditCard}
          subtitle={`${pendingBookings.length} awaiting checkout`}
          isLoading={bookingsLoading}
        />
      </div>

      {/* Fleet Occupancy & Revenue by Route Analytics Card */}
      <Card className="border-border/60">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary" />
                Fleet Occupancy & Revenue by Route
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Settled ticket yield (tier fares + ₹25 fee) and live coach seat utilization per corridor.
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-primary hover:bg-primary/5 self-start sm:self-auto"
              onClick={() => navigate("/routes")}
            >
              Manage Routes <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {routesLoading || tripsLoading || bookingsLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          ) : routeAnalytics.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center space-y-2">
              <RouteIcon className="w-7 h-7 text-muted-foreground/50 mx-auto" />
              <p className="text-sm font-medium text-foreground">
                No route performance data yet
              </p>
              <p className="text-xs text-muted-foreground">
                Add transit routes and schedule trips to track corridor occupancy and revenue.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {routeAnalytics.slice(0, 6).map((row) => {
                  const revenueRatio =
                    row.revenue > 0 ? Math.max(0.04, row.revenue / maxRouteRevenue) : 0;
                  const occupancyRatio =
                    row.occupancyPct > 0 ? row.occupancyPct / 100 : 0;
                  const isFocused = inspectedRoute?.routeId === row.routeId;

                  return (
                    <div
                      key={row.routeId}
                      onMouseEnter={() => setHoveredRouteId(row.routeId)}
                      onFocus={() => setHoveredRouteId(row.routeId)}
                      tabIndex={0}
                      className={cn(
                        "rounded-xl border p-3.5 transition-colors cursor-default outline-none",
                        isFocused
                          ? "border-primary/40 bg-primary/[0.04]"
                          : "border-border/60 bg-secondary/20 hover:bg-secondary/35"
                      )}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="text-sm font-semibold text-foreground truncate"
                              title={row.routeName}
                            >
                              {row.routeName}
                            </span>
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono px-1.5 py-0 whitespace-nowrap tabular-nums"
                            >
                              {row.tripCount}{" "}
                              {row.tripCount === 1 ? "trip" : "trips"}
                            </Badge>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 text-xs tabular-nums shrink-0">
                          <span className="text-muted-foreground">
                            Occupancy:{" "}
                            <strong className="text-foreground">
                              {row.occupancyPct}%
                            </strong>{" "}
                            <span className="text-[11px]">
                              ({row.bookedSeats}/{row.totalCapacity})
                            </span>
                          </span>
                          <span className="font-bold text-foreground text-sm">
                            ₹{row.revenue.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>

                      {/* Dual-track horizontal bars */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                            <span>Revenue Share</span>
                            <span className="tabular-nums">
                              {row.paidTickets}{" "}
                              {row.paidTickets === 1 ? "ticket" : "tickets"}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                            <motion.div
                              initial={{ transform: "scaleX(0)" }}
                              animate={{
                                transform: `scaleX(${revenueRatio})`,
                              }}
                              transition={{
                                duration: 0.4,
                                ease: [0.23, 1, 0.32, 1],
                              }}
                              style={{ transformOrigin: "left" }}
                              className="h-full w-full rounded-full bg-primary"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                            <span>Seat Load Factor</span>
                            <span className="tabular-nums">
                              {row.reservedSeats > 0
                                ? `${row.reservedSeats} on hold`
                                : `${row.occupancyPct}% filled`}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                            <motion.div
                              initial={{ transform: "scaleX(0)" }}
                              animate={{
                                transform: `scaleX(${occupancyRatio})`,
                              }}
                              transition={{
                                duration: 0.4,
                                ease: [0.23, 1, 0.32, 1],
                              }}
                              style={{ transformOrigin: "left" }}
                              className={cn(
                                "h-full w-full rounded-full",
                                row.occupancyPct >= 75
                                  ? "bg-emerald-500"
                                  : row.occupancyPct >= 35
                                    ? "bg-blue-500"
                                    : "bg-amber-500"
                              )}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Hover Inspector Strip */}
              {inspectedRoute && (
                <div className="rounded-xl border border-border/60 bg-secondary/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-primary shrink-0">
                      Corridor Inspector
                    </span>
                    <span className="font-semibold text-foreground truncate">
                      {inspectedRoute.routeName}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
                    <span>
                      Base Fares:{" "}
                      <strong className="text-foreground">
                        ₹{inspectedRoute.baseRevenue.toLocaleString("en-IN")}
                      </strong>
                    </span>
                    <span>
                      Statutory Fees:{" "}
                      <strong className="text-foreground">
                        ₹{inspectedRoute.feeRevenue.toLocaleString("en-IN")}
                      </strong>
                    </span>
                    <span>
                      Avg Ticket:{" "}
                      <strong className="text-foreground">
                        ₹
                        {inspectedRoute.paidTickets > 0
                          ? Math.round(
                              inspectedRoute.revenue /
                                inspectedRoute.paidTickets
                            ).toLocaleString("en-IN")
                          : 0}
                      </strong>
                    </span>
                    <span>
                      Active Holds:{" "}
                      <strong className="text-foreground">
                        {inspectedRoute.reservedSeats}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Operations Matrix & Recent Activity */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-7">
        {/* Trip Dispatch & Distribution */}
        <Card className="lg:col-span-4 border-border/60">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Activity className="h-4 w-4 text-primary" />
                  Trip Dispatch & Schedule Breakdown
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Status distribution across all scheduled, boarding, and active trips.
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-primary hover:bg-primary/5 shrink-0"
                onClick={() => navigate("/trips")}
              >
                View All Trips <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-3 gap-4 text-center tabular-nums">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  {activeTripsCount}
                </div>
                <div className="text-xs font-semibold text-muted-foreground mt-1 flex items-center justify-center gap-1">
                  <Activity className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />{" "}
                  In Progress
                </div>
              </div>
              <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/20">
                <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
                  {upcomingTripsCount}
                </div>
                <div className="text-xs font-semibold text-muted-foreground mt-1 flex items-center justify-center gap-1">
                  <Clock className="w-3 h-3 text-blue-600 dark:text-blue-400" />{" "}
                  Scheduled
                </div>
              </div>
              <div className="p-4 rounded-xl bg-secondary/80 border border-border/60">
                <div className="text-2xl font-black text-foreground">
                  {tripCounts.COMPLETED}
                </div>
                <div className="text-xs font-semibold text-muted-foreground mt-1 flex items-center justify-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-muted-foreground" />{" "}
                  Completed
                </div>
              </div>
            </div>

            {/* Trip Status Distribution Bar */}
            <div className="space-y-2.5 pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-muted-foreground text-[11px]">
                  Trip Status Distribution
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {totalTripsCount} total {totalTripsCount === 1 ? "trip" : "trips"}
                </span>
              </div>

              {totalTripsCount === 0 ? (
                <div className="h-3 w-full rounded-full bg-secondary flex items-center justify-center">
                  <span className="sr-only">No trips scheduled</span>
                </div>
              ) : (
                <div
                  className="h-3 w-full rounded-full bg-secondary overflow-hidden flex gap-0.5"
                  role="img"
                  aria-label="Trip status distribution bar"
                >
                  {TRIP_STATUS_META.map((meta) => {
                    const count = tripCounts[meta.key] || 0;
                    if (count === 0) return null;
                    const pct = (count / totalTripsCount) * 100;
                    return (
                      <div
                        key={meta.key}
                        style={{ width: `${pct}%` }}
                        title={`${meta.label}: ${count} (${Math.round(pct)}%)`}
                        className={cn(
                          "h-full transition-[width] duration-300 first:rounded-l-full last:rounded-r-full",
                          meta.colorClass
                        )}
                      />
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground tabular-nums">
                {TRIP_STATUS_META.map((meta) => {
                  const count = tripCounts[meta.key] || 0;
                  const pct =
                    totalTripsCount > 0
                      ? Math.round((count / totalTripsCount) * 100)
                      : 0;
                  return (
                    <span
                      key={meta.key}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span
                        className={cn("h-2 w-2 rounded-full", meta.dotClass)}
                      />
                      <span>{meta.label}:</span>
                      <strong className="text-foreground">
                        {count}
                      </strong>
                      <span className="opacity-70">({pct}%)</span>
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Network Infrastructure Summary */}
            <div className="pt-4 border-t border-border/40 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Network Infrastructure
              </h4>
              <div className="grid grid-cols-2 gap-3 text-sm tabular-nums">
                <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/40 border">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <RouteIcon className="w-4 h-4 text-primary" /> Active Routes:
                  </span>
                  <span className="font-bold text-foreground">
                    {routes?.length || 0}
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/40 border">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="w-4 h-4 text-primary" /> Terminals & Stops:
                  </span>
                  <span className="font-bold text-foreground">
                    {stops?.length || 0}
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Recent Bookings Feed */}
        <Card className="lg:col-span-3 border-border/60">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" />
                  Recent Reservations
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Latest passenger booking requests.
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-primary hover:bg-primary/5 shrink-0"
                onClick={() => navigate("/bookings")}
              >
                All Bookings <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {bookingsLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full rounded-lg" />
                ))}
              </div>
            ) : recentBookings.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-sm">
                No recent bookings recorded.
              </div>
            ) : (
              <div className="space-y-3">
                {recentBookings.map((b: any) => {
                  const fare = getSeatFareBreakdown(b.seat?.seatNumber);
                  return (
                    <div
                      key={b.id}
                      className="p-3 rounded-xl border border-border/50 bg-secondary/20 hover:bg-secondary/40 transition-colors flex items-center justify-between gap-3 text-xs tabular-nums"
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="font-semibold text-foreground flex items-center gap-1.5 min-w-0">
                          <Users className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate">
                            {b.passenger?.name || "Passenger"}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                            (Seat {b.seat?.seatNumber ?? "?"})
                          </span>
                        </div>
                        <div
                          className="text-[11px] text-muted-foreground truncate"
                          title={b.trip?.route?.name || "Express Line"}
                        >
                          {b.trip?.route?.name || "Express Line"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-semibold text-foreground">
                          ₹{fare.totalFare}
                        </span>
                        {getStatusBadge(b.paymentStatus)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
