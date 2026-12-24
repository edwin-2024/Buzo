import { useMemo, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { LayoutGroup, motion } from "motion/react"
import { addDays, format, isSameDay, parseISO } from "date-fns"
import {
  AlertCircle,
  Armchair,
  ArrowLeftRight,
  ArrowUpDown,
  Bus,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Filter,
  MapPin,
  Moon,
  Radio,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { StopPicker } from "@/components/transit/stop-picker"
import { api } from "@/lib/axios"
import { EASE_OUT, TAB_SPRING } from "@/lib/motion"
import {
  getOrderedStops,
  getTripFareRange,
  type Stop,
  type Trip,
} from "@/lib/routes"
import { cn } from "@/lib/utils"

const SORT_OPTIONS = [
  { id: "departure", label: "Earliest departure" },
  { id: "duration", label: "Fastest trip" },
  { id: "availability", label: "Most seats left" },
] as const

const TIME_WINDOWS = [
  { id: "ALL", label: "Any time", icon: null },
  { id: "MORNING", label: "06–12", icon: Sun },
  { id: "AFTERNOON", label: "12–18", icon: Sunset },
  { id: "EVENING", label: "18–24", icon: Moon },
] as const

type SortBy = (typeof SORT_OPTIONS)[number]["id"]
type TimeWindow = (typeof TIME_WINDOWS)[number]["id"]

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  const source = searchParams.get("source")
  const destination = searchParams.get("destination")
  const dateStr = searchParams.get("date")

  const [sortBy, setSortBy] = useState<SortBy>("departure")
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("ALL")
  const [includePastTrips, setIncludePastTrips] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [expandedTripId, setExpandedTripId] = useState<string | null>(null)
  const [dateOpen, setDateOpen] = useState(false)
  const [swapRotation, setSwapRotation] = useState(0)

  const {
    data: stops,
    isLoading: stopsLoading,
    isError: stopsError,
    refetch: refetchStops,
  } = useQuery<Stop[]>({
    queryKey: ["stops"],
    queryFn: async () => {
      const { data } = await api.get("/stops")
      return data
    },
  })

  const originParam = useMemo(
    () => (source ? stops?.find((s) => s.id === source)?.name : undefined),
    [source, stops]
  )
  const destinationParam = useMemo(
    () =>
      destination ? stops?.find((s) => s.id === destination)?.name : undefined,
    [destination, stops]
  )

  const selectedDate = useMemo(() => {
    if (!dateStr) return undefined
    try {
      const parsed = parseISO(dateStr)
      return Number.isNaN(parsed.getTime()) ? undefined : parsed
    } catch {
      return undefined
    }
  }, [dateStr])

  const needsStopLookup = Boolean(source || destination)
  const stopsLookupFailed = needsStopLookup && stopsError
  const canQueryTrips = !needsStopLookup || (!stopsLoading && !stopsError)
  const tzOffsetMinutes = dateStr
    ? String((selectedDate ?? new Date()).getTimezoneOffset())
    : null

  const {
    data: trips,
    isLoading: tripsLoading,
    isError,
    refetch: refetchTrips,
  } = useQuery<Trip[]>({
    queryKey: [
      "trips",
      {
        source: source || null,
        destination: destination || null,
        origin: originParam || null,
        destinationName: destinationParam || null,
        date: dateStr || null,
        tzOffsetMinutes,
      },
    ],
    queryFn: async () => {
      const params: Record<string, string> = {}
      if (originParam) params.origin = originParam
      if (destinationParam) params.destination = destinationParam
      if (dateStr && tzOffsetMinutes !== null) {
        params.date = dateStr
        params.tzOffsetMinutes = tzOffsetMinutes
      }
      const { data } = await api.get("/trips", { params })
      return data
    },
    enabled: canQueryTrips,
  })

  const isLoading = tripsLoading || (needsStopLookup && stopsLoading)

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setSearchParams(next, { replace: true })
  }

  const handleSwapRoute = () => {
    if (!source && !destination) return
    updateParams({
      source: destination || null,
      destination: source || null,
    })
    setSwapRotation((prev) => prev + 180)
  }

  const sourceName =
    originParam ||
    (stopsLookupFailed && source ? "Selected origin" : "All origins")
  const destName =
    destinationParam ||
    (stopsLookupFailed && destination
      ? "Selected destination"
      : "All destinations")

  const { matchingBookableTrips, hiddenPastCount } = useMemo(() => {
    if (!Array.isArray(trips)) {
      return { matchingBookableTrips: [] as Trip[], hiddenPastCount: 0 }
    }

    const matches: Trip[] = []
    let pastCount = 0

    for (const trip of trips) {
      if (dateStr) {
        const dep = new Date(trip.departureTime)
        if (Number.isNaN(dep.getTime())) continue
        const tripDateLocal = format(dep, "yyyy-MM-dd")
        if (tripDateLocal !== dateStr) continue
      }

      const routeStops = getOrderedStops(trip)
      if (source && destination) {
        const sourceStop = routeStops.find((s) => s.stopId === source)
        const destStop = routeStops.find((s) => s.stopId === destination)
        if (!sourceStop || !destStop || sourceStop.order >= destStop.order) continue
      } else if (source) {
        if (!routeStops.some((s) => s.stopId === source)) continue
      } else if (destination) {
        if (!routeStops.some((s) => s.stopId === destination)) continue
      }

      if (timeWindow !== "ALL") {
        const depHour = new Date(trip.departureTime).getHours()
        if (timeWindow === "MORNING" && (depHour < 6 || depHour >= 12)) continue
        if (timeWindow === "AFTERNOON" && (depHour < 12 || depHour >= 18)) continue
        if (timeWindow === "EVENING" && (depHour < 18 || depHour >= 24)) continue
      }

      const isInactive =
        trip.status === "COMPLETED" || trip.status === "CANCELLED"
      if (isInactive) {
        pastCount += 1
        if (!includePastTrips) continue
      }

      matches.push(trip)
    }

    return { matchingBookableTrips: matches, hiddenPastCount: pastCount }
  }, [trips, dateStr, source, destination, timeWindow, includePastTrips])

  const sortedTrips = useMemo(() => {
    return [...matchingBookableTrips].sort((a, b) => {
      if (sortBy === "departure") {
        return (
          new Date(a.departureTime).getTime() -
          new Date(b.departureTime).getTime()
        )
      }
      if (sortBy === "duration") {
        const durA =
          new Date(a.arrivalTime).getTime() -
          new Date(a.departureTime).getTime()
        const durB =
          new Date(b.arrivalTime).getTime() -
          new Date(b.departureTime).getTime()
        return durA - durB
      }
      const seatsA = a.seats?.filter((s) => s.status === "AVAILABLE").length ?? 0
      const seatsB = b.seats?.filter((s) => s.status === "AVAILABLE").length ?? 0
      return seatsB - seatsA
    })
  }, [matchingBookableTrips, sortBy])

  const formatTime = (dateString: string) =>
    new Date(dateString).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })

  const formatDateReadable = (dateString: string) =>
    new Date(dateString).toLocaleDateString([], {
      month: "short",
      day: "numeric",
      weekday: "short",
    })

  const getDuration = (start: string, end: string) => {
    const ms = Math.max(0, new Date(end).getTime() - new Date(start).getTime())
    const hours = Math.floor(ms / (1000 * 60 * 60))
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60))
    return `${hours}h ${minutes}m`
  }

  const hasRouteOrFilters = Boolean(
    source || destination || dateStr || timeWindow !== "ALL" || includePastTrips
  )
  const today = new Date()

  const resetAllFilters = () => {
    setTimeWindow("ALL")
    setIncludePastTrips(false)
    setSearchParams(new URLSearchParams(), { replace: true })
  }

  return (
    <div className="container mx-auto max-w-6xl px-4 py-7 sm:px-6">
      {/* Header & Inline Route Switcher */}
      <div className="card-luxe mb-6 space-y-4 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span>Route search</span>
              <span>·</span>
              <span>
                {selectedDate
                  ? format(selectedDate, "EEE, MMM d")
                  : "All upcoming dates"}
              </span>
              <span>·</span>
              <span className="font-semibold text-foreground">
                {sortedTrips.length} coach{sortedTrips.length === 1 ? "" : "es"}
              </span>
            </div>
            <h1 className="flex flex-wrap items-center gap-1.5 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              <span>{sourceName}</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              <span>{destName}</span>
            </h1>
          </div>

          {hasRouteOrFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="self-start rounded-xl text-xs text-muted-foreground hover:text-foreground gap-1.5 sm:self-auto"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset all
            </Button>
          )}
        </div>

        <div className="grid items-center gap-2.5 border-t border-border pt-4 md:grid-cols-[1fr_auto_1fr_1fr]">
          <StopPicker
            variant="compact"
            allowAll
            label="Origin"
            placeholder="All origins"
            value={source}
            stops={stops}
            onChange={(id) => updateParams({ source: id })}
            icon={<MapPin className="h-4 w-4 text-primary-ink" />}
            oppositeStopId={destination}
            oppositeRoleLabel="Destination"
          />

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleSwapRoute}
              disabled={!source && !destination}
              title="Swap origin and destination"
              aria-label="Swap origin and destination"
              className="btn-tactile flex h-9 w-9 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <motion.span
                animate={{ rotate: swapRotation }}
                transition={TAB_SPRING}
                className="inline-flex items-center justify-center"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </motion.span>
            </button>
          </div>

          <StopPicker
            variant="compact"
            allowAll
            label="Destination"
            placeholder="All destinations"
            value={destination}
            stops={stops}
            onChange={(id) => updateParams({ destination: id })}
            icon={<Compass className="h-4 w-4 text-success" />}
            oppositeStopId={source}
            oppositeRoleLabel="Origin"
          />

          <Popover open={dateOpen} onOpenChange={setDateOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "btn-tactile flex h-12 w-full items-center justify-between rounded-xl border border-input bg-card px-3 text-left hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  dateOpen && "ring-2 ring-ring border-foreground/25"
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="flex min-w-0 flex-col">
                    <span className="text-xs font-medium leading-none text-muted-foreground">
                      Date
                    </span>
                    <span className="mt-1 truncate font-mono text-xs font-semibold tabular-nums text-foreground">
                      {selectedDate
                        ? format(selectedDate, "EEE, MMM d")
                        : "Any date"}
                    </span>
                  </div>
                </div>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150",
                    dateOpen && "rotate-180"
                  )}
                />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="w-auto rounded-xl border-border bg-popover p-0 shadow-xl"
            >
              <div className="flex items-center gap-1.5 border-b border-border p-2.5">
                {[
                  { label: "Today", offset: 0 },
                  { label: "Tomorrow", offset: 1 },
                ].map((preset) => {
                  const target = addDays(today, preset.offset)
                  const active = selectedDate
                    ? isSameDay(selectedDate, target)
                    : false
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        updateParams({ date: format(target, "yyyy-MM-dd") })
                        setDateOpen(false)
                      }}
                      className={cn(
                        "btn-tactile rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-secondary text-foreground hover:bg-secondary/80"
                      )}
                    >
                      {preset.label}
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => {
                    updateParams({ date: null })
                    setDateOpen(false)
                  }}
                  className={cn(
                    "btn-tactile ml-auto rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer",
                    !selectedDate
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Any date
                </button>
              </div>
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => {
                  updateParams({ date: d ? format(d, "yyyy-MM-dd") : null })
                  setDateOpen(false)
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-4">
        {/* Sidebar Filters (collapsible on narrow screens so results appear above the fold) */}
        <aside className="md:col-span-1">
          <Card className="card-luxe overflow-hidden rounded-2xl md:sticky md:top-[76px]">
            <CardHeader className="border-b border-border bg-secondary/40 p-0">
              <button
                type="button"
                onClick={() => setFiltersOpen((prev) => !prev)}
                aria-expanded={filtersOpen}
                className="btn-tactile flex w-full items-center justify-between p-4 pb-3 text-left md:pointer-events-none cursor-pointer"
              >
                <CardTitle className="flex items-center gap-2 text-sm font-bold">
                  <Filter className="h-4 w-4 text-primary-ink" />
                  Filter &amp; sort
                </CardTitle>
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground md:hidden">
                  {timeWindow !== "ALL" || includePastTrips || sortBy !== "departure"
                    ? "Active"
                    : "Options"}
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 transition-transform duration-150",
                      filtersOpen && "rotate-180"
                    )}
                  />
                </span>
              </button>
            </CardHeader>
            <CardContent
              className={cn(
                "space-y-5 p-4 text-sm md:block",
                filtersOpen ? "block" : "hidden"
              )}
            >
              {/* Sort Pills */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <ArrowUpDown className="h-3.5 w-3.5 text-primary-ink" />
                  Sort by
                </div>
                <LayoutGroup id="search-sort-group">
                  <div
                    role="tablist"
                    aria-label="Sort trips"
                    className="relative isolate grid grid-cols-1 gap-1"
                  >
                    {SORT_OPTIONS.map((option) => {
                      const isActive = sortBy === option.id
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setSortBy(option.id)}
                          className={cn(
                            "btn-tactile relative w-full rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors duration-150 cursor-pointer",
                            isActive
                              ? "text-primary-foreground"
                              : "bg-secondary/60 text-foreground hover:bg-secondary"
                          )}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="search-sort-pill"
                              transition={TAB_SPRING}
                              className="absolute inset-0 z-0 rounded-lg bg-primary"
                            />
                          )}
                          <span className="relative z-10">{option.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </LayoutGroup>
              </div>

              {/* Departure Window Pills */}
              <div className="space-y-2 border-t border-border pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Clock className="h-3.5 w-3.5 text-primary-ink" />
                  Departure window
                </div>
                <LayoutGroup id="search-time-group">
                  <div
                    role="tablist"
                    aria-label="Departure time window"
                    className="relative isolate grid grid-cols-2 gap-1.5"
                  >
                    {TIME_WINDOWS.map((win) => {
                      const isActive = timeWindow === win.id
                      const Icon = win.icon
                      return (
                        <button
                          key={win.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setTimeWindow(win.id)}
                          className={cn(
                            "btn-tactile relative flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold tabular-nums transition-colors duration-150 cursor-pointer",
                            isActive
                              ? "text-primary-foreground"
                              : "bg-secondary/60 text-foreground hover:bg-secondary"
                          )}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="search-time-pill"
                              transition={TAB_SPRING}
                              className="absolute inset-0 z-0 rounded-lg bg-primary"
                            />
                          )}
                          <span className="relative z-10 flex items-center gap-1">
                            {Icon && <Icon className="h-3.5 w-3.5" />}
                            {win.label}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </LayoutGroup>
              </div>

              {/* Past trips switch */}
              <div className="space-y-2 border-t border-border pt-4">
                <div className="text-xs font-semibold text-muted-foreground">
                  Trip status
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includePastTrips}
                  onClick={() => setIncludePastTrips((prev) => !prev)}
                  className={cn(
                    "btn-tactile flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer",
                    includePastTrips
                      ? "border-primary/40 bg-primary/10 text-foreground"
                      : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span className="truncate">Include past / cancelled</span>
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-foreground">
                    {includePastTrips
                      ? "On"
                      : hiddenPastCount > 0
                        ? `+${hiddenPastCount}`
                        : "Off"}
                  </span>
                </button>
              </div>

              <div className="space-y-1.5 border-t border-border pt-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Radio className="h-3.5 w-3.5 text-success shrink-0" />
                  Live GPS on every coach
                </div>
                <div className="flex items-center gap-2">
                  <Armchair className="h-3.5 w-3.5 text-primary-ink shrink-0" />
                  Reserved seat selection
                </div>
              </div>
            </CardContent>
          </Card>
        </aside>

        {/* Results Stream */}
        <section className="space-y-4 md:col-span-3">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="rounded-2xl">
                <CardContent className="p-5">
                  <Skeleton className="h-28 w-full rounded-xl" />
                </CardContent>
              </Card>
            ))
          ) : stopsLookupFailed || isError ? (
            <div className="card-luxe space-y-4 rounded-2xl p-10 text-center">
              <AlertCircle className="mx-auto h-10 w-10 text-destructive-ink" />
              <div>
                <div className="text-lg font-bold">
                  {stopsLookupFailed
                    ? "Unable to load stops"
                    : "Unable to load schedules"}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {stopsLookupFailed
                    ? "We couldn't resolve the selected origin or destination stops. Please try again."
                    : "Check that the API server is running and try again."}
                </p>
              </div>
              <Button
                onClick={() => {
                  if (stopsLookupFailed) void refetchStops()
                  else void refetchTrips()
                }}
                className="gap-2 rounded-xl font-semibold"
              >
                <RotateCcw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          ) : sortedTrips.length > 0 ? (
            sortedTrips.map((trip, idx) => {
              const routeStops = getOrderedStops(trip)
              const totalSeats = trip.bus?.capacity || 40
              const availableSeats =
                trip.seats?.filter((s) => s.status === "AVAILABLE").length ??
                totalSeats
              const isExpanded = expandedTripId === trip.id
              const seatRatio = Math.min(
                1,
                Math.max(0.08, availableSeats / totalSeats)
              )
              const { minPrice, maxPrice } = getTripFareRange(trip)
              const intermediateCount = Math.max(0, routeStops.length - 2)
              const stopLabel =
                intermediateCount === 0
                  ? "Non-stop"
                  : `${intermediateCount} stop${intermediateCount === 1 ? "" : "s"}`
              const isInactiveTrip =
                trip.status === "COMPLETED" || trip.status === "CANCELLED"
              const stopDrawerId = `trip-stops-${trip.id}`

              return (
                <motion.div
                  key={trip.id}
                  initial={{ opacity: 0, transform: "translateY(8px)" }}
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  transition={{
                    duration: 0.2,
                    delay: Math.min(idx, 6) * 0.03,
                    ease: EASE_OUT,
                  }}
                >
                  <Card className="card-luxe card-luxe-hover overflow-hidden rounded-2xl">
                    <CardContent className="p-5 sm:p-6">
                      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
                        {/* Route & Schedule */}
                        <div className="w-full flex-1 space-y-3.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className="border-primary/25 bg-primary/10 font-mono text-xs font-semibold text-primary-ink"
                            >
                              {trip.bus?.number || "Coach"}
                            </Badge>
                            <span className="text-base font-bold text-foreground">
                              {trip.route?.name}
                            </span>
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-xs font-semibold tabular-nums",
                                availableSeats > 10
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-success"
                                  : availableSeats > 0
                                    ? "border-amber-500/30 bg-amber-500/10 text-warning"
                                    : "border-destructive/30 bg-destructive/10 text-destructive-ink"
                              )}
                            >
                              {availableSeats > 0
                                ? `${availableSeats} seats left`
                                : "Sold out"}
                            </Badge>
                            {availableSeats > 0 && (
                              <div
                                className="hidden h-1.5 w-14 overflow-hidden rounded-full border border-border bg-secondary sm:block"
                                title={`${Math.round(seatRatio * 100)}% available`}
                              >
                                <div
                                  className={cn(
                                    "h-full w-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                                    availableSeats > 10
                                      ? "bg-emerald-500"
                                      : "bg-amber-500"
                                  )}
                                  style={{ transform: `scaleX(${seatRatio})` }}
                                />
                              </div>
                            )}
                            <Badge
                              variant={isInactiveTrip ? "destructive" : "secondary"}
                              className="text-xs font-medium"
                            >
                              {trip.status.replace("_", " ")}
                            </Badge>
                          </div>

                          {routeStops.length >= 2 && (
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground">
                                {routeStops[0]?.stop?.name}
                              </span>
                              <span className="text-primary-ink">→</span>
                              <span className="font-semibold text-foreground">
                                {routeStops[routeStops.length - 1]?.stop?.name}
                              </span>
                              <span className="font-mono tabular-nums">
                                ({routeStops.length} stops)
                              </span>
                            </div>
                          )}

                          {/* Responsive Timeline: stacked compact on < sm, 3-col on sm+ */}
                          <div className="rounded-xl border border-border bg-secondary/40 p-3.5">
                            <div className="flex flex-col gap-3 sm:hidden">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <span className="block text-xs text-muted-foreground">
                                    Departure
                                  </span>
                                  <span className="font-mono text-lg font-bold tabular-nums text-foreground">
                                    {formatTime(trip.departureTime)}
                                  </span>
                                  <span className="block text-xs text-muted-foreground tabular-nums">
                                    {formatDateReadable(trip.departureTime)}
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="block text-xs text-muted-foreground">
                                    Arrival
                                  </span>
                                  <span className="font-mono text-lg font-bold tabular-nums text-foreground">
                                    {formatTime(trip.arrivalTime)}
                                  </span>
                                  <span className="block text-xs text-muted-foreground tabular-nums">
                                    {formatDateReadable(trip.arrivalTime)}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
                                <span className="font-mono font-semibold text-primary-ink tabular-nums">
                                  {getDuration(trip.departureTime, trip.arrivalTime)}
                                </span>
                                <span>·</span>
                                <span className="tabular-nums">{stopLabel}</span>
                              </div>
                            </div>

                            <div className="hidden items-center gap-5 sm:grid sm:grid-cols-3">
                              <div>
                                <div className="text-xs font-medium text-muted-foreground">
                                  Departure
                                </div>
                                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-foreground">
                                  {formatTime(trip.departureTime)}
                                </div>
                                <div className="text-xs text-muted-foreground tabular-nums">
                                  {formatDateReadable(trip.departureTime)}
                                </div>
                              </div>

                              <div className="flex flex-col items-center text-center">
                                <span className="mb-1 rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-primary-ink">
                                  {getDuration(trip.departureTime, trip.arrivalTime)}
                                </span>
                                <div className="my-0.5 flex w-full items-center gap-1">
                                  <div className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                                  <div className="h-0 w-full border-t border-dashed border-muted-foreground/50" />
                                  <div className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                                </div>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {stopLabel}
                                </span>
                              </div>

                              <div className="text-right">
                                <div className="text-xs font-medium text-muted-foreground">
                                  Arrival
                                </div>
                                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-foreground">
                                  {formatTime(trip.arrivalTime)}
                                </div>
                                <div className="text-xs text-muted-foreground tabular-nums">
                                  {formatDateReadable(trip.arrivalTime)}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5">
                                <Sparkles className="h-3 w-3 text-primary-ink" />
                                Wi-Fi
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5">
                                <Armchair className="h-3 w-3 text-primary-ink" />
                                Reclining
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5">
                                <MapPin className="h-3 w-3 text-success" />
                                Live GPS
                              </span>
                            </div>

                            {intermediateCount > 0 && (
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-controls={stopDrawerId}
                                onClick={() =>
                                  setExpandedTripId((prev) =>
                                    prev === trip.id ? null : trip.id
                                  )
                                }
                                className="btn-tactile flex items-center gap-1 text-xs font-semibold text-primary-ink hover:underline cursor-pointer tabular-nums"
                              >
                                <ChevronDown
                                  className={cn(
                                    "h-3.5 w-3.5 transition-transform duration-150",
                                    isExpanded && "rotate-180"
                                  )}
                                />
                                {isExpanded
                                  ? `Hide ${intermediateCount} stop${intermediateCount === 1 ? "" : "s"}`
                                  : `View ${intermediateCount} stop${intermediateCount === 1 ? "" : "s"}`}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Price & Actions (cleanly stacked below on < sm) */}
                        <div className="flex w-full shrink-0 flex-col gap-3 border-t border-border pt-4 lg:w-44 lg:items-end lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                          <div className="flex items-baseline justify-between gap-2 lg:block lg:text-right">
                            <span className="text-xs font-medium text-muted-foreground">
                              {minPrice === maxPrice ? "Seat fare" : "Fares from"}
                            </span>
                            <div className="font-mono text-2xl font-extrabold tabular-nums text-primary-ink">
                              ₹{minPrice}
                            </div>
                            <div className="hidden text-xs text-muted-foreground tabular-nums lg:block">
                              {minPrice === maxPrice
                                ? "Before GST"
                                : `₹${minPrice}–₹${maxPrice}`}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 lg:flex lg:w-full lg:flex-col">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/track?tripId=${trip.id}`)}
                              className="h-10 w-full rounded-xl text-xs font-semibold gap-1.5"
                            >
                              <Radio className="h-3.5 w-3.5 text-success" />
                              Live radar
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => navigate(`/booking/${trip.id}`)}
                              disabled={availableSeats === 0 || isInactiveTrip}
                              className="h-10 w-full rounded-xl text-xs font-semibold gap-1.5"
                            >
                              <Armchair className="h-3.5 w-3.5" />
                              {isInactiveTrip
                                ? trip.status === "CANCELLED"
                                  ? "Cancelled"
                                  : "Completed"
                                : availableSeats === 0
                                  ? "Sold out"
                                  : "Select seat"}
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* Collapsible Stops Drawer (GPU grid-rows) */}
                      {intermediateCount > 0 && (
                        <div
                          id={stopDrawerId}
                          aria-hidden={!isExpanded}
                          className={cn(
                            "grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                            isExpanded
                              ? "grid-rows-[1fr] opacity-100"
                              : "grid-rows-[0fr] opacity-0"
                          )}
                        >
                          <div className="overflow-hidden">
                            <div className="mt-4 space-y-2.5 rounded-xl border border-border bg-secondary/40 p-4">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                <MapPin className="h-3.5 w-3.5 text-primary-ink" />
                                Route stops
                              </div>
                              <div className="relative space-y-2 pl-3 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-border">
                                {routeStops.map((s, stopIdx) => {
                                  const isFirst = stopIdx === 0
                                  const isLast = stopIdx === routeStops.length - 1
                                  return (
                                    <div
                                      key={s.stopId || stopIdx}
                                      className="relative flex items-center gap-2.5 text-xs"
                                    >
                                      <div
                                        className={cn(
                                          "z-10 h-2 w-2 shrink-0 rounded-full",
                                          isFirst
                                            ? "bg-emerald-500"
                                            : isLast
                                              ? "bg-rose-500"
                                              : "bg-primary"
                                        )}
                                      />
                                      <span
                                        className={cn(
                                          "font-medium",
                                          isFirst || isLast
                                            ? "font-semibold text-foreground"
                                            : "text-muted-foreground"
                                        )}
                                      >
                                        {s.stop?.name}
                                      </span>
                                      {s.distanceFromStart !== undefined && (
                                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                          {s.distanceFromStart} km
                                        </span>
                                      )}
                                      {(isFirst || isLast) && (
                                        <Badge
                                          variant="outline"
                                          className="px-1.5 py-0 text-xs font-normal"
                                        >
                                          {isFirst ? "Origin" : "Destination"}
                                        </Badge>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </motion.div>
              )
            })
          ) : (
            <div className="card-luxe space-y-4 rounded-2xl p-10 text-center sm:p-14">
              <Bus className="mx-auto h-11 w-11 text-muted-foreground/60" />
              <div>
                <h3 className="text-lg font-bold text-foreground">
                  No coaches match this search
                </h3>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  {dateStr
                    ? `No bookable departures found on ${dateStr} for this route and time window.`
                    : "No bookable coaches match the selected route or departure window."}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                {dateStr && (
                  <Button
                    onClick={() => updateParams({ date: null })}
                    className="rounded-xl font-semibold"
                  >
                    Search any date
                  </Button>
                )}
                {hiddenPastCount > 0 && !includePastTrips && (
                  <Button
                    variant="outline"
                    onClick={() => setIncludePastTrips(true)}
                    className="rounded-xl font-semibold tabular-nums"
                  >
                    Show {hiddenPastCount} past trip
                    {hiddenPastCount === 1 ? "" : "s"}
                  </Button>
                )}
                {hasRouteOrFilters && (
                  <Button
                    variant="outline"
                    onClick={resetAllFilters}
                    className="rounded-xl font-semibold"
                  >
                    Show all routes
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
