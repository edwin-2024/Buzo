import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { motion } from "motion/react"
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
  BarChart3,
  Plus,
} from "lucide-react"

import { stopsApi } from "@/api/stops"
import { routesApi } from "@/api/routes"
import { busesApi } from "@/api/buses"
import { driversApi } from "@/api/drivers"
import { tripsApi } from "@/api/trips"
import { bookingsApi } from "@/api/bookings"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { StatusBadge } from "@/components/status-badge"
import { QueryErrorState } from "@/components/ui/query-error-state"
import { getSeatFareBreakdown } from "@/lib/fare"
import { EASE_OUT } from "@/lib/motion"
import { cn } from "@/lib/utils"

interface StopItem {
  id: string
}

interface RouteItem {
  id: string
  name: string
}

interface BusItem {
  id: string
  capacity?: number
}

interface DriverItem {
  id: string
}

interface TripSeat {
  status?: string
}

interface TripItem {
  id: string
  routeId?: string
  status?: string
  route?: { name?: string }
  bus?: { capacity?: number }
  seats?: TripSeat[]
}

interface BookingItem {
  id: string
  paymentStatus?: string
  createdAt?: string
  passenger?: { name?: string }
  seat?: { seatNumber?: number | string }
  trip?: { routeId?: string; route?: { id?: string; name?: string } }
}

function StatCard({
  title,
  value,
  icon: Icon,
  subtitle,
  isLoading,
}: {
  title: string
  value?: number | string
  icon: typeof Bus
  subtitle?: string
  isLoading: boolean
}) {
  return (
    <Card className="card-linear hover:border-primary/40 transition-colors">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-1.5">
        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </CardTitle>
        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary-ink shrink-0">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        {isLoading ? (
          <Skeleton className="h-8 w-24 mt-1" />
        ) : (
          <div>
            <div className="text-2xl font-bold tracking-tight kpi-metric text-foreground">
              {value ?? 0}
            </div>
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-1 tabular-nums truncate">
                {subtitle}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

interface RouteAnalyticsRow {
  routeId: string
  routeName: string
  revenue: number
  baseRevenue: number
  feeRevenue: number
  paidTickets: number
  tripCount: number
  bookedSeats: number
  reservedSeats: number
  totalCapacity: number
  occupancyPct: number
}

const TRIP_STATUS_META = [
  {
    key: "IN_PROGRESS",
    label: "In Progress",
    colorClass: "bg-success",
    dotClass: "bg-success",
  },
  {
    key: "BOARDING",
    label: "Boarding",
    colorClass: "bg-warning",
    dotClass: "bg-warning",
  },
  {
    key: "SCHEDULED",
    label: "Scheduled",
    colorClass: "bg-primary",
    dotClass: "bg-primary",
  },
  {
    key: "COMPLETED",
    label: "Completed",
    colorClass: "bg-muted-foreground/50",
    dotClass: "bg-muted-foreground/50",
  },
  {
    key: "CANCELLED",
    label: "Cancelled",
    colorClass: "bg-destructive",
    dotClass: "bg-destructive",
  },
] as const

export function DashboardPage() {
  const navigate = useNavigate()
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null)

  const stopsQuery = useQuery<StopItem[]>({
    queryKey: ["stops"],
    queryFn: stopsApi.getAll,
  })

  const routesQuery = useQuery<RouteItem[]>({
    queryKey: ["routes"],
    queryFn: routesApi.getAll,
  })

  const busesQuery = useQuery<BusItem[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  })

  const driversQuery = useQuery<DriverItem[]>({
    queryKey: ["drivers"],
    queryFn: driversApi.getAll,
  })

  const tripsQuery = useQuery<TripItem[]>({
    queryKey: ["trips"],
    queryFn: tripsApi.getAll,
  })

  const bookingsQuery = useQuery<BookingItem[]>({
    queryKey: ["bookings"],
    queryFn: bookingsApi.getAll,
  })

  const stops = stopsQuery.data
  const routes = routesQuery.data
  const buses = busesQuery.data
  const drivers = driversQuery.data
  const trips = tripsQuery.data
  const bookings = bookingsQuery.data

  const paidBookings = useMemo(
    () => (bookings ?? []).filter((b) => b.paymentStatus === "PAID"),
    [bookings]
  )

  const pendingBookings = useMemo(
    () => (bookings ?? []).filter((b) => b.paymentStatus === "PENDING"),
    [bookings]
  )

  const revenueStats = useMemo(() => {
    return paidBookings.reduce(
      (acc, b) => {
        const fare = getSeatFareBreakdown(b.seat?.seatNumber)
        acc.base += fare.baseFare
        acc.fees += fare.statutoryFee
        acc.total += fare.totalFare
        return acc
      },
      { base: 0, fees: 0, total: 0 }
    )
  }, [paidBookings])

  const tripCounts = useMemo(() => {
    const counts: Record<string, number> = {
      IN_PROGRESS: 0,
      BOARDING: 0,
      SCHEDULED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    }
    for (const t of trips ?? []) {
      if (t.status && t.status in counts) {
        counts[t.status] += 1
      }
    }
    return counts
  }, [trips])

  const totalTripsCount = trips?.length ?? 0
  const activeTripsCount = tripCounts.IN_PROGRESS
  const upcomingTripsCount = tripCounts.SCHEDULED + tripCounts.BOARDING

  const routeAnalytics = useMemo<RouteAnalyticsRow[]>(() => {
    const map = new Map<string, RouteAnalyticsRow>()

    const ensureRow = (routeId: string, routeName: string) => {
      let row = map.get(routeId)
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
        }
        map.set(routeId, row)
      }
      return row
    }

    for (const r of routes ?? []) {
      ensureRow(r.id, r.name)
    }

    for (const t of trips ?? []) {
      if (!t.routeId) continue
      const row = ensureRow(t.routeId, t.route?.name || "Express Line")
      if (t.status === "CANCELLED") continue

      row.tripCount += 1
      const seats = Array.isArray(t.seats) ? t.seats : []
      const capacity = seats.length > 0 ? seats.length : t.bus?.capacity ?? 0
      const booked = seats.filter((s) => s.status === "BOOKED").length
      const reserved = seats.filter((s) => s.status === "RESERVED").length

      row.totalCapacity += capacity
      row.bookedSeats += booked
      row.reservedSeats += reserved
    }

    for (const b of paidBookings) {
      const routeId = b.trip?.routeId || b.trip?.route?.id
      if (!routeId) continue
      const row = ensureRow(routeId, b.trip?.route?.name || "Express Line")
      const fare = getSeatFareBreakdown(b.seat?.seatNumber)
      row.revenue += fare.totalFare
      row.baseRevenue += fare.baseFare
      row.feeRevenue += fare.statutoryFee
      row.paidTickets += 1
    }

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        occupancyPct:
          row.totalCapacity > 0
            ? Math.min(100, Math.round((row.bookedSeats / row.totalCapacity) * 100))
            : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.occupancyPct - a.occupancyPct)
  }, [routes, trips, paidBookings])

  const maxRouteRevenue = useMemo(
    () => Math.max(1, ...routeAnalytics.map((r) => r.revenue)),
    [routeAnalytics]
  )

  const inspectedRoute = useMemo(() => {
    if (routeAnalytics.length === 0) return null
    return (
      routeAnalytics.find((r) => r.routeId === hoveredRouteId) ??
      routeAnalytics[0]
    )
  }, [routeAnalytics, hoveredRouteId])

  const recentBookings = useMemo(() => {
    if (!bookings) return []
    return [...bookings]
      .sort(
        (a, b) =>
          Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "")
      )
      .slice(0, 6)
  }, [bookings])

  const hasAnyError =
    stopsQuery.isError ||
    routesQuery.isError ||
    busesQuery.isError ||
    driversQuery.isError ||
    tripsQuery.isError ||
    bookingsQuery.isError

  const retryFailed = () => {
    if (stopsQuery.isError) void stopsQuery.refetch()
    if (routesQuery.isError) void routesQuery.refetch()
    if (busesQuery.isError) void busesQuery.refetch()
    if (driversQuery.isError) void driversQuery.refetch()
    if (tripsQuery.isError) void tripsQuery.refetch()
    if (bookingsQuery.isError) void bookingsQuery.refetch()
  }

  return (
    <div className="space-y-5">
      {/* Compact Command Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">
          Live revenue yield, corridor seat load factors, and dispatch readiness.
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate("/trips")}
            className="btn-tactile"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            Schedule Trip
          </Button>
          <Button
            size="sm"
            onClick={() => navigate("/live-map")}
            className="btn-tactile"
          >
            <Activity className="w-3.5 h-3.5 mr-1.5" />
            Live Radar
          </Button>
        </div>
      </div>

      {hasAnyError && (
        <QueryErrorState
          title="Some operational metrics failed to load"
          description="Verify your API connection and retry to refresh affected KPIs."
          onRetry={retryFailed}
          isRetrying={
            stopsQuery.isFetching ||
            routesQuery.isFetching ||
            busesQuery.isFetching ||
            driversQuery.isFetching ||
            tripsQuery.isFetching ||
            bookingsQuery.isFetching
          }
          className="p-5 flex-col sm:flex-row sm:text-left sm:justify-between"
        />
      )}

      {/* Compact KPI Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Gross Revenue"
          value={`₹${revenueStats.total.toLocaleString("en-IN")}`}
          icon={TrendingUp}
          subtitle={
            paidBookings.length > 0
              ? `${paidBookings.length} paid • ₹${revenueStats.fees.toLocaleString("en-IN")} fees`
              : "0 confirmed tickets"
          }
          isLoading={bookingsQuery.isLoading}
        />
        <StatCard
          title="Active Trips"
          value={activeTripsCount}
          icon={Activity}
          subtitle={`${upcomingTripsCount} scheduled / boarding`}
          isLoading={tripsQuery.isLoading}
        />
        <StatCard
          title="Fleet Coaches"
          value={buses?.length}
          icon={Bus}
          subtitle={`${drivers?.length ?? 0} registered drivers`}
          isLoading={busesQuery.isLoading}
        />
        <StatCard
          title="Total Bookings"
          value={bookings?.length}
          icon={CreditCard}
          subtitle={`${pendingBookings.length} pending checkout`}
          isLoading={bookingsQuery.isLoading}
        />
      </div>

      {/* Fleet Occupancy & Revenue by Route */}
      <Card className="card-linear">
        <CardHeader className="p-5 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary-ink" />
                Corridor Occupancy & Revenue
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Settled ticket yield (tier fares + ₹25 fee) and coach seat load factor.
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs text-primary-ink hover:bg-primary/8 self-start sm:self-auto"
              onClick={() => navigate("/routes")}
            >
              Manage Routes <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-5 pt-0 space-y-4">
          {routesQuery.isError || tripsQuery.isError || bookingsQuery.isError ? (
            <QueryErrorState
              title="Corridor analytics unavailable"
              description="Could not load route, trip, or booking records."
              onRetry={retryFailed}
              isRetrying={
                routesQuery.isFetching ||
                tripsQuery.isFetching ||
                bookingsQuery.isFetching
              }
            />
          ) : routesQuery.isLoading ||
            tripsQuery.isLoading ||
            bookingsQuery.isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : routeAnalytics.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center space-y-1.5">
              <RouteIcon className="w-6 h-6 text-muted-foreground mx-auto" />
              <p className="text-sm font-medium text-foreground">
                No route performance data yet
              </p>
              <p className="text-xs text-muted-foreground">
                Add transit routes and schedule trips to track corridor occupancy and revenue.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                {routeAnalytics.slice(0, 6).map((row) => {
                  const revenueRatio =
                    row.revenue > 0
                      ? Math.max(0.04, row.revenue / maxRouteRevenue)
                      : 0
                  const occupancyRatio =
                    row.occupancyPct > 0 ? row.occupancyPct / 100 : 0
                  const isFocused = inspectedRoute?.routeId === row.routeId

                  return (
                    <div
                      key={row.routeId}
                      onMouseEnter={() => setHoveredRouteId(row.routeId)}
                      onFocus={() => setHoveredRouteId(row.routeId)}
                      onClick={() =>
                        navigate(
                          `/routes?q=${encodeURIComponent(row.routeName)}`
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault()
                          navigate(
                            `/routes?q=${encodeURIComponent(row.routeName)}`
                          )
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      aria-label={`Inspect route ${row.routeName}: ${row.occupancyPct}% occupancy, ₹${row.revenue.toLocaleString("en-IN")} revenue`}
                      className={cn(
                        "rounded-lg border p-3.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isFocused
                          ? "border-primary/45 bg-primary/[0.05]"
                          : "border-border bg-secondary/20 hover:bg-secondary/40"
                      )}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-sm font-semibold text-foreground truncate"
                            title={row.routeName}
                          >
                            {row.routeName}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-xs font-mono px-1.5 py-0 whitespace-nowrap tabular-nums"
                          >
                            {row.tripCount}{" "}
                            {row.tripCount === 1 ? "trip" : "trips"}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-4 text-xs tabular-nums shrink-0">
                          <span className="text-muted-foreground">
                            Load:{" "}
                            <strong className="text-foreground">
                              {row.occupancyPct}%
                            </strong>{" "}
                            ({row.bookedSeats}/{row.totalCapacity})
                          </span>
                          <span className="font-bold text-foreground text-sm">
                            ₹{row.revenue.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
                            <span>Revenue Share</span>
                            <span className="tabular-nums">
                              {row.paidTickets}{" "}
                              {row.paidTickets === 1 ? "ticket" : "tickets"}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: revenueRatio }}
                              transition={{ duration: 0.22, ease: EASE_OUT }}
                              style={{ transformOrigin: "left" }}
                              className="h-full w-full rounded-full bg-primary"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
                            <span>Seat Load Factor</span>
                            <span className="tabular-nums">
                              {row.reservedSeats > 0
                                ? `${row.reservedSeats} on hold`
                                : `${row.occupancyPct}% filled`}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: occupancyRatio }}
                              transition={{ duration: 0.22, ease: EASE_OUT }}
                              style={{ transformOrigin: "left" }}
                              className={cn(
                                "h-full w-full rounded-full",
                                row.occupancyPct >= 75
                                  ? "bg-success"
                                  : row.occupancyPct >= 35
                                    ? "bg-primary"
                                    : "bg-warning"
                              )}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              {inspectedRoute && (
                <div className="rounded-lg border border-border bg-secondary/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold uppercase tracking-wider text-primary-ink shrink-0">
                      Inspector
                    </span>
                    <span className="font-semibold text-foreground truncate">
                      {inspectedRoute.routeName}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
                    <span>
                      Base:{" "}
                      <strong className="text-foreground">
                        ₹{inspectedRoute.baseRevenue.toLocaleString("en-IN")}
                      </strong>
                    </span>
                    <span>
                      Fees:{" "}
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
                      Holds:{" "}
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

      {/* Dispatch Distribution & Recent Reservations */}
      <div className="grid gap-5 lg:grid-cols-7">
        <Card className="lg:col-span-4 card-linear">
          <CardHeader className="p-5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Activity className="h-4 w-4 text-primary-ink" />
                  Trip Dispatch Breakdown
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Status distribution across scheduled, boarding, and active trips.
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-primary-ink hover:bg-primary/8 shrink-0"
                onClick={() => navigate("/trips")}
              >
                All Trips <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-0 space-y-5">
            {tripsQuery.isError ? (
              <QueryErrorState
                title="Unable to load trip metrics"
                description="Failed to retrieve scheduled trips."
                onRetry={() => void tripsQuery.refetch()}
                isRetrying={tripsQuery.isFetching}
              />
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 text-center tabular-nums">
                  <div className="p-3.5 rounded-lg bg-success/10 border border-success/25">
                    <div className="text-2xl font-bold text-success kpi-metric">
                      {activeTripsCount}
                    </div>
                    <div className="text-xs font-medium text-muted-foreground mt-1 flex items-center justify-center gap-1">
                      <Activity className="w-3.5 h-3.5 text-success" />
                      In Progress
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-primary/10 border border-primary/25">
                    <div className="text-2xl font-bold text-primary-ink kpi-metric">
                      {upcomingTripsCount}
                    </div>
                    <div className="text-xs font-medium text-muted-foreground mt-1 flex items-center justify-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-primary-ink" />
                      Scheduled
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-secondary border border-border">
                    <div className="text-2xl font-bold text-foreground kpi-metric">
                      {tripCounts.COMPLETED}
                    </div>
                    <div className="text-xs font-medium text-muted-foreground mt-1 flex items-center justify-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground" />
                      Completed
                    </div>
                  </div>
                </div>

                {/* GPU scaleX Trip Status Distribution Bar */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold uppercase tracking-wider text-muted-foreground">
                      Status Distribution
                    </span>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {totalTripsCount} total
                    </span>
                  </div>

                  {totalTripsCount === 0 ? (
                    <div className="h-2.5 w-full rounded-full bg-secondary">
                      <span className="sr-only">No trips scheduled</span>
                    </div>
                  ) : (
                    <div
                      className="h-2.5 w-full rounded-full bg-secondary overflow-hidden flex gap-0.5"
                      role="img"
                      aria-label="Trip status distribution bar"
                    >
                      {TRIP_STATUS_META.map((meta) => {
                        const count = tripCounts[meta.key] ?? 0
                        if (count === 0) return null
                        const pct = (count / totalTripsCount) * 100
                        return (
                          <motion.div
                            key={meta.key}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 0.22, ease: EASE_OUT }}
                            style={{
                              width: `${pct}%`,
                              transformOrigin: "left",
                            }}
                            title={`${meta.label}: ${count} (${Math.round(pct)}%)`}
                            className={cn(
                              "h-full first:rounded-l-full last:rounded-r-full",
                              meta.colorClass
                            )}
                          />
                        )
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground tabular-nums">
                    {TRIP_STATUS_META.map((meta) => {
                      const count = tripCounts[meta.key] ?? 0
                      const pct =
                        totalTripsCount > 0
                          ? Math.round((count / totalTripsCount) * 100)
                          : 0
                      return (
                        <span
                          key={meta.key}
                          className="inline-flex items-center gap-1.5"
                        >
                          <span
                            className={cn("h-2 w-2 rounded-full", meta.dotClass)}
                          />
                          <span>{meta.label}:</span>
                          <strong className="text-foreground">{count}</strong>
                          <span className="opacity-75">({pct}%)</span>
                        </span>
                      )
                    })}
                  </div>
                </div>
              </>
            )}

            <div className="pt-4 border-t border-border space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Network Infrastructure
              </h4>
              <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <button
                  type="button"
                  onClick={() => navigate("/routes")}
                  className="flex items-center justify-between p-3 rounded-lg bg-secondary/40 border border-border row-hover-subtle transition-colors cursor-pointer btn-tactile"
                >
                  <span className="flex items-center gap-2 text-muted-foreground font-medium">
                    <RouteIcon className="w-4 h-4 text-primary-ink" /> Routes
                  </span>
                  <span className="font-bold text-foreground text-sm">
                    {routes?.length ?? 0}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/stops")}
                  className="flex items-center justify-between p-3 rounded-lg bg-secondary/40 border border-border row-hover-subtle transition-colors cursor-pointer btn-tactile"
                >
                  <span className="flex items-center gap-2 text-muted-foreground font-medium">
                    <MapPin className="w-4 h-4 text-primary-ink" /> Stops
                  </span>
                  <span className="font-bold text-foreground text-sm">
                    {stops?.length ?? 0}
                  </span>
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-3 card-linear">
          <CardHeader className="p-5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary-ink" />
                  Recent Reservations
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  Latest passenger booking activity.
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-primary-ink hover:bg-primary/8 shrink-0"
                onClick={() => navigate("/bookings")}
              >
                All Bookings <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            {bookingsQuery.isError ? (
              <QueryErrorState
                title="Unable to load bookings"
                description="Failed to retrieve recent reservations."
                onRetry={() => void bookingsQuery.refetch()}
                isRetrying={bookingsQuery.isFetching}
              />
            ) : bookingsQuery.isLoading ? (
              <div className="space-y-2.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-lg" />
                ))}
              </div>
            ) : recentBookings.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-xs">
                No recent bookings recorded.
              </div>
            ) : (
              <div className="space-y-2">
                {recentBookings.map((b) => {
                  const fare = getSeatFareBreakdown(b.seat?.seatNumber)
                  return (
                    <div
                      key={b.id}
                      className="p-3 rounded-lg border border-border bg-secondary/20 row-hover-subtle transition-colors flex items-center justify-between gap-3 text-xs tabular-nums"
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="font-semibold text-foreground flex items-center gap-1.5 min-w-0">
                          <Users className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate">
                            {b.passenger?.name || "Passenger"}
                          </span>
                          <span className="text-xs text-muted-foreground font-mono shrink-0">
                            (#{b.seat?.seatNumber ?? "?"})
                          </span>
                        </div>
                        <div
                          className="text-xs text-muted-foreground truncate"
                          title={b.trip?.route?.name || "Express Line"}
                        >
                          {b.trip?.route?.name || "Express Line"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-semibold text-foreground">
                          ₹{fare.totalFare}
                        </span>
                        <StatusBadge status={b.paymentStatus || "PENDING"} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
