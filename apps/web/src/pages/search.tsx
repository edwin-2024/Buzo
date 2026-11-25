import { useMemo, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { AnimatePresence, motion } from "motion/react"
import { addDays, format, isSameDay, parseISO } from "date-fns"
import {
  AlertCircle,
  Armchair,
  ArrowLeftRight,
  ArrowUpDown,
  Bus,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Filter,
  MapPin,
  Moon,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Sunset,
  X,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/axios"
import { resolveSeatPricing, type SeatPricingInput } from "@/lib/seat-pricing"
import { cn } from "@/lib/utils"

interface Stop {
  id: string
  name: string
  latitude?: number
  longitude?: number
}

interface RouteStop {
  stopId: string
  order: number
  distanceFromStart?: number
  stop?: Stop
}

interface TripSeat extends SeatPricingInput {
  id: string
  seatNumber: number
  status: "AVAILABLE" | "RESERVED" | "BOOKED"
}

interface Trip {
  id: string
  busId: string
  departureTime: string
  arrivalTime: string
  status: "SCHEDULED" | "BOARDING" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED"
  bus?: {
    id: string
    number: string
    capacity: number
  }
  route?: {
    id: string
    name: string
    stops?: RouteStop[]
    routeStops?: RouteStop[]
  }
  seats?: TripSeat[]
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const
const PILL_SPRING = { type: "spring" as const, duration: 0.35, bounce: 0.15 }

const SORT_OPTIONS = [
  { id: "departure", label: "Earliest Departure" },
  { id: "duration", label: "Fastest Trip" },
  { id: "availability", label: "Most Seats Available" },
] as const

const TIME_WINDOWS = [
  { id: "ALL", label: "Any Time", icon: null },
  { id: "MORNING", label: "06:00–12:00", icon: Sun },
  { id: "AFTERNOON", label: "12:00–18:00", icon: Sunset },
  { id: "EVENING", label: "18:00–24:00", icon: Moon },
] as const

type SortBy = (typeof SORT_OPTIONS)[number]["id"]
type TimeWindow = (typeof TIME_WINDOWS)[number]["id"]

function getOrderedStops(trip: Trip): RouteStop[] {
  const raw = trip.route?.stops || trip.route?.routeStops || []
  return [...raw].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

function getTripFareRange(trip: Trip): { minPrice: number; maxPrice: number } {
  const allSeats = Array.isArray(trip.seats) ? trip.seats : []
  const availableSeats = allSeats.filter((s) => s.status === "AVAILABLE")
  const seatList = availableSeats.length > 0 ? availableSeats : allSeats
  const prices =
    seatList.length > 0
      ? seatList.map((s) => resolveSeatPricing(s, s.seatNumber).price)
      : Array.from(
          { length: trip.bus?.capacity || 40 },
          (_, i) => resolveSeatPricing(null, i + 1).price
        )

  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)
  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    return { minPrice: 599, maxPrice: 749 }
  }
  return { minPrice, maxPrice }
}

interface CompactStopPickerProps {
  label: string
  allLabel: string
  value: string | null
  stops: Stop[] | undefined
  onSelect: (stopId: string | null) => void
  icon: React.ReactNode
  oppositeStopId?: string | null
  oppositeLabel?: string
}

function CompactStopPicker({
  label,
  allLabel,
  value,
  stops,
  onSelect,
  icon,
  oppositeStopId,
  oppositeLabel,
}: CompactStopPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")

  const selectedStop = useMemo(
    () => stops?.find((s) => s.id === value),
    [stops, value]
  )

  const filtered = useMemo(() => {
    if (!stops) return []
    const q = query.trim().toLowerCase()
    if (!q) return stops
    return stops.filter((s) => s.name.toLowerCase().includes(q))
  }, [stops, query])

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setQuery("")
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-11 w-full items-center justify-between rounded-xl border border-input bg-background px-3 text-left transition-[border-color,box-shadow] duration-150 hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
            open && "ring-2 ring-ring border-foreground/30"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="shrink-0">{icon}</span>
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground leading-none">
                {label}
              </span>
              <span className="text-xs font-semibold text-foreground truncate mt-0.5">
                {selectedStop ? selectedStop.name : allLabel}
              </span>
            </div>
          </div>
          <ChevronDown
            className={cn(
              "w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
              open && "rotate-180"
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[280px] p-2 rounded-2xl shadow-xl">
        <div className="relative mb-2">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter terminals..."
            className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className="absolute right-2 top-2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1">
          <button
            type="button"
            onClick={() => {
              onSelect(null)
              setOpen(false)
            }}
            className={cn(
              "flex w-full items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer",
              !value ? "bg-secondary text-foreground font-semibold" : "hover:bg-secondary/60 text-muted-foreground"
            )}
          >
            <span>{allLabel}</span>
            {!value && <Check className="h-3.5 w-3.5 text-primary" />}
          </button>
          {filtered.map((stop) => {
            const isSelected = stop.id === value
            const isOpposite = stop.id === oppositeStopId
            return (
              <button
                key={stop.id}
                type="button"
                disabled={isOpposite}
                onClick={() => {
                  onSelect(stop.id)
                  setOpen(false)
                }}
                className={cn(
                  "flex w-full items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs transition-colors duration-150",
                  isOpposite
                    ? "opacity-45 cursor-not-allowed"
                    : isSelected
                      ? "bg-secondary text-foreground font-semibold cursor-pointer"
                      : "hover:bg-secondary/60 text-foreground cursor-pointer"
                )}
              >
                <span className="truncate pr-2">{stop.name}</span>
                {isOpposite && oppositeLabel ? (
                  <span className="text-[10px] text-muted-foreground shrink-0">{oppositeLabel}</span>
                ) : isSelected ? (
                  <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                ) : null}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  const source = searchParams.get("source")
  const destination = searchParams.get("destination")
  const dateStr = searchParams.get("date")

  const [sortBy, setSortBy] = useState<SortBy>("departure")
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("ALL")
  const [includePastTrips, setIncludePastTrips] = useState(false)
  const [expandedTripId, setExpandedTripId] = useState<string | null>(null)
  const [dateOpen, setDateOpen] = useState(false)
  const [swapRotation, setSwapRotation] = useState(0)

  const { data: stops } = useQuery<Stop[]>({
    queryKey: ["stops"],
    queryFn: async () => {
      const { data } = await api.get("/stops")
      return data
    },
  })

  const { data: trips, isLoading, isError } = useQuery<Trip[]>({
    queryKey: ["trips"],
    queryFn: async () => {
      const { data } = await api.get("/trips")
      return data
    },
  })

  const selectedDate = useMemo(() => {
    if (!dateStr) return undefined
    try {
      const parsed = parseISO(dateStr)
      return Number.isNaN(parsed.getTime()) ? undefined : parsed
    } catch {
      return undefined
    }
  }, [dateStr])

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

  const sourceName = stops?.find((s) => s.id === source)?.name || "All Routes"
  const destName = stops?.find((s) => s.id === destination)?.name || "All Destinations"

  // Base route/date/time filter before status split so we can report hidden past trips count
  const { matchingBookableTrips, hiddenPastCount } = useMemo(() => {
    if (!trips) return { matchingBookableTrips: [] as Trip[], hiddenPastCount: 0 }

    const matchesRouteAndTime: Trip[] = []
    let pastCount = 0

    for (const trip of trips) {
      if (dateStr) {
        const tripDate = format(new Date(trip.departureTime), "yyyy-MM-dd")
        if (tripDate !== dateStr) continue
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

      const isInactive = trip.status === "COMPLETED" || trip.status === "CANCELLED"
      if (isInactive) {
        pastCount += 1
        if (!includePastTrips) continue
      }

      matchesRouteAndTime.push(trip)
    }

    return { matchingBookableTrips: matchesRouteAndTime, hiddenPastCount: pastCount }
  }, [trips, dateStr, source, destination, timeWindow, includePastTrips])

  const sortedTrips = useMemo(() => {
    return [...matchingBookableTrips].sort((a, b) => {
      if (sortBy === "departure") {
        return new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime()
      }
      if (sortBy === "duration") {
        const durA = new Date(a.arrivalTime).getTime() - new Date(a.departureTime).getTime()
        const durB = new Date(b.arrivalTime).getTime() - new Date(b.departureTime).getTime()
        return durA - durB
      }
      const seatsA = a.seats?.filter((s) => s.status === "AVAILABLE").length ?? 0
      const seatsB = b.seats?.filter((s) => s.status === "AVAILABLE").length ?? 0
      return seatsB - seatsA
    })
  }, [matchingBookableTrips, sortBy])

  const formatTime = (dateString: string) =>
    new Date(dateString).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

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

  const toggleTripExpand = (tripId: string) => {
    setExpandedTripId((prev) => (prev === tripId ? null : tripId))
  }

  const hasRouteOrFilters = Boolean(source || destination || dateStr || timeWindow !== "ALL" || includePastTrips)
  const today = new Date()

  const resetAllFilters = () => {
    setTimeWindow("ALL")
    setIncludePastTrips(false)
    setSearchParams(new URLSearchParams(), { replace: true })
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-6xl">
      {/* Header + Inline Route & Date Switcher */}
      <div className="mb-8 bg-card border border-border rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1 tabular-nums">
              <span>Route Search</span>
              <span>•</span>
              <span>{selectedDate ? format(selectedDate, "EEE, MMM d") : "All Upcoming Dates"}</span>
              <span>•</span>
              <span className="text-foreground">
                {sortedTrips.length} {sortedTrips.length === 1 ? "Coach" : "Coaches"} Found
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex flex-wrap items-center gap-2">
              <span>{sourceName}</span>
              <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
              <span>{destName}</span>
            </h1>
          </div>

          {hasRouteOrFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="self-start sm:self-auto text-xs text-muted-foreground hover:text-foreground gap-1.5 rounded-xl"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset All
            </Button>
          )}
        </div>

        {/* Inline Route & Date Switcher */}
        <div className="grid gap-2.5 md:grid-cols-[1fr_auto_1fr_1fr] items-center pt-4 border-t border-border/60">
          <CompactStopPicker
            label="Origin"
            allLabel="All Origins"
            value={source}
            stops={stops}
            onSelect={(id) => updateParams({ source: id })}
            icon={<MapPin className="w-4 h-4 text-primary" />}
            oppositeStopId={destination}
            oppositeLabel="Destination"
          />

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleSwapRoute}
              disabled={!source && !destination}
              title="Swap origin & destination"
              aria-label="Swap origin and destination"
              className="h-9 w-9 rounded-full border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground transition-[transform,background-color,border-color,color] duration-150 flex items-center justify-center cursor-pointer active:scale-[0.95] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <motion.span
                animate={{ rotate: swapRotation }}
                transition={PILL_SPRING}
                className="inline-flex items-center justify-center"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </motion.span>
            </button>
          </div>

          <CompactStopPicker
            label="Destination"
            allLabel="All Destinations"
            value={destination}
            stops={stops}
            onSelect={(id) => updateParams({ destination: id })}
            icon={<Compass className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
            oppositeStopId={source}
            oppositeLabel="Origin"
          />

          <Popover open={dateOpen} onOpenChange={setDateOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "flex h-11 w-full items-center justify-between rounded-xl border border-input bg-background px-3 text-left transition-[border-color,box-shadow] duration-150 hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  dateOpen && "ring-2 ring-ring border-foreground/30"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CalendarIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex flex-col min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground leading-none">
                      Journey Date
                    </span>
                    <span className="text-xs font-semibold text-foreground truncate mt-0.5 tabular-nums">
                      {selectedDate ? format(selectedDate, "EEE, MMM d") : "Any Upcoming Date"}
                    </span>
                  </div>
                </div>
                <ChevronDown
                  className={cn(
                    "w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
                    dateOpen && "rotate-180"
                  )}
                />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-0 rounded-2xl shadow-2xl">
              <div className="flex items-center gap-1.5 p-2.5 border-b border-border/60">
                {[
                  { label: "Today", offset: 0 },
                  { label: "Tomorrow", offset: 1 },
                ].map((preset) => {
                  const target = addDays(today, preset.offset)
                  const active = selectedDate ? isSameDay(selectedDate, target) : false
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        updateParams({ date: format(target, "yyyy-MM-dd") })
                        setDateOpen(false)
                      }}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-secondary hover:bg-secondary/80 text-foreground"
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
                    "ml-auto px-2.5 py-1 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer",
                    !selectedDate
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Any Date
                </button>
              </div>
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => {
                  updateParams({ date: d ? format(d, "yyyy-MM-dd") : null })
                  setDateOpen(false)
                }}
                initialFocus
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-4">
        {/* Filters & Sorting Sidebar */}
        <div className="md:col-span-1 space-y-4">
          <Card className="rounded-2xl border shadow-xs overflow-hidden">
            <CardHeader className="p-4 pb-3 border-b bg-muted/20">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Filter className="w-4 h-4 text-primary" /> Filter &amp; Sort
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-5 text-sm">
              {/* Sort By Selector with layoutId pill */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-primary" /> Sort By
                </label>
                <div className="relative isolate grid grid-cols-1 gap-1.5">
                  {SORT_OPTIONS.map((option) => {
                    const isActive = sortBy === option.id
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setSortBy(option.id)}
                        className={cn(
                          "relative w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer",
                          isActive
                            ? "text-primary-foreground"
                            : "bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="search-sort-pill"
                            transition={PILL_SPRING}
                            className="absolute inset-0 z-0 rounded-xl bg-primary shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{option.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Time of Day Filter with layoutId pill */}
              <div className="space-y-2 pt-3 border-t border-border/60">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-primary" /> Departure Window
                </label>
                <div className="relative isolate grid grid-cols-2 gap-1.5">
                  {TIME_WINDOWS.map((win) => {
                    const isActive = timeWindow === win.id
                    const Icon = win.icon
                    return (
                      <button
                        key={win.id}
                        type="button"
                        onClick={() => setTimeWindow(win.id)}
                        className={cn(
                          "relative flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors duration-150 tabular-nums cursor-pointer",
                          isActive
                            ? "text-primary-foreground font-bold"
                            : "bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="search-time-pill"
                            transition={PILL_SPRING}
                            className="absolute inset-0 z-0 rounded-xl bg-primary shadow-xs"
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-1">
                          {Icon && <Icon className="w-3 h-3" />}
                          {win.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Status Filtering Toggle */}
              <div className="space-y-2 pt-3 border-t border-border/60">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Trip Status
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includePastTrips}
                  onClick={() => setIncludePastTrips((prev) => !prev)}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-colors duration-150 cursor-pointer",
                    includePastTrips
                      ? "bg-primary/10 border-primary/30 text-foreground"
                      : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span className="truncate">Include completed / cancelled</span>
                  <span className="font-mono text-[11px] font-bold tabular-nums shrink-0">
                    {includePastTrips ? "ON" : hiddenPastCount > 0 ? `+${hiddenPastCount}` : "OFF"}
                  </span>
                </button>
              </div>

              {/* Perks summary */}
              <div className="space-y-1.5 pt-3 border-t border-border/60 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-emerald-500" /> Live GPS radar on all trips
                </div>
                <div className="flex items-center gap-1.5">
                  <Armchair className="w-3.5 h-3.5 text-primary" /> Tiered seat selection
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Results Stream */}
        <div className="md:col-span-3 space-y-4">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="rounded-3xl">
                <CardContent className="p-6">
                  <Skeleton className="h-28 w-full rounded-xl" />
                </CardContent>
              </Card>
            ))
          ) : isError ? (
            <div className="text-center py-12 bg-card border rounded-3xl p-8">
              <AlertCircle className="w-10 h-10 text-destructive mx-auto mb-3" />
              <div className="font-bold text-lg">Unable to load schedules</div>
              <p className="text-muted-foreground text-sm mt-1">
                Please ensure the backend API is running.
              </p>
            </div>
          ) : sortedTrips.length > 0 ? (
            sortedTrips.map((trip, idx) => {
              const routeStops = getOrderedStops(trip)
              const totalSeats = trip.bus?.capacity || 40
              const availableSeats =
                trip.seats?.filter((s) => s.status === "AVAILABLE").length ?? totalSeats
              const isExpanded = expandedTripId === trip.id
              const seatPercent = Math.round((availableSeats / totalSeats) * 100)
              const { minPrice, maxPrice } = getTripFareRange(trip)
              const intermediateCount = Math.max(0, routeStops.length - 2)
              const stopLabel =
                intermediateCount === 0
                  ? "Non-Stop Express"
                  : `${intermediateCount} Intermediate Stop${intermediateCount === 1 ? "" : "s"}`
              const isInactiveTrip =
                trip.status === "COMPLETED" || trip.status === "CANCELLED"

              return (
                <motion.div
                  key={trip.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: Math.min(idx, 8) * 0.035,
                    ease: EASE_OUT,
                  }}
                >
                  <Card className="group card-luxe card-luxe-hover rounded-3xl overflow-hidden">
                    <CardContent className="p-6">
                      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
                        {/* Bus Info & Times */}
                        <div className="space-y-4 flex-1 w-full">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Badge
                              variant="outline"
                              className="font-extrabold text-xs bg-primary/10 text-primary border-primary/25 px-2.5 py-0.5"
                            >
                              {trip.bus?.number || "Coach"}
                            </Badge>
                            <span className="text-base font-black text-foreground">
                              {trip.route?.name}
                            </span>
                            <span className="text-xs text-muted-foreground font-medium hidden sm:inline tabular-nums">
                              • {trip.bus?.capacity ? `${trip.bus.capacity}-Seat Executive Coach` : "Executive Coach"}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[10px] font-bold px-2 py-0.5 tabular-nums",
                                  availableSeats > 10
                                    ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/25"
                                    : availableSeats > 0
                                      ? "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/25"
                                      : "text-destructive bg-destructive/10 border-destructive/25"
                                )}
                              >
                                {availableSeats > 0 ? `${availableSeats} seats left` : "Sold Out"}
                              </Badge>
                              {availableSeats > 0 && (
                                <div
                                  className="w-12 h-1.5 bg-secondary rounded-full overflow-hidden hidden sm:inline-block border border-border/60"
                                  title={`${seatPercent}% seats available`}
                                >
                                  <div
                                    className={cn(
                                      "h-full transition-[width] duration-300",
                                      availableSeats > 10 ? "bg-emerald-500" : "bg-amber-500"
                                    )}
                                    style={{ width: `${Math.min(100, Math.max(8, seatPercent))}%` }}
                                  />
                                </div>
                              )}
                            </div>
                            <Badge
                              variant={isInactiveTrip ? "destructive" : "secondary"}
                              className="text-[10px] uppercase font-bold tracking-wider"
                            >
                              {trip.status.replace("_", " ")}
                            </Badge>
                          </div>

                          {/* Origin to Destination line */}
                          {routeStops.length >= 2 && (
                            <div className="text-xs text-muted-foreground font-medium flex flex-wrap items-center gap-2">
                              <span className="text-foreground font-bold">
                                {routeStops[0]?.stop?.name}
                              </span>
                              <span className="text-primary font-bold">→</span>
                              <span className="text-foreground font-bold">
                                {routeStops[routeStops.length - 1]?.stop?.name}
                              </span>
                              <span className="text-muted-foreground font-mono tabular-nums">
                                ({routeStops.length} stops)
                              </span>
                            </div>
                          )}

                          {/* Time Grid with Visual Timeline Connector */}
                          <div className="grid grid-cols-3 gap-2 sm:gap-6 items-center pt-1 bg-secondary/30 p-3.5 rounded-2xl border border-border/50">
                            <div>
                              <div className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">
                                Departure
                              </div>
                              <div className="text-xl sm:text-2xl font-black text-foreground mt-0.5 tabular-nums">
                                {formatTime(trip.departureTime)}
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5 font-medium tabular-nums">
                                {formatDateReadable(trip.departureTime)}
                              </div>
                            </div>

                            <div className="flex flex-col items-center text-center">
                              <span className="text-[11px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full mb-1 tabular-nums">
                                {getDuration(trip.departureTime, trip.arrivalTime)}
                              </span>
                              <div className="w-full flex items-center gap-1 my-0.5">
                                <div className="h-2 w-2 rounded-full bg-primary ring-2 ring-primary/20 shrink-0" />
                                <div className="h-0.5 w-full bg-border border-t border-dashed border-muted-foreground/40" />
                                <div className="h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20 shrink-0" />
                              </div>
                              <span className="text-[10px] text-muted-foreground font-medium tabular-nums">
                                {stopLabel}
                              </span>
                            </div>

                            <div className="text-right">
                              <div className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">
                                Arrival
                              </div>
                              <div className="text-xl sm:text-2xl font-black text-foreground mt-0.5 tabular-nums">
                                {formatTime(trip.arrivalTime)}
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5 font-medium tabular-nums">
                                {formatDateReadable(trip.arrivalTime)}
                              </div>
                            </div>
                          </div>

                          {/* Amenities & Stops Toggle */}
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="px-2 py-0.5 rounded-md bg-secondary/80 text-muted-foreground text-[10px] font-semibold flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-primary" /> Onboard Wi-Fi
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-secondary/80 text-muted-foreground text-[10px] font-semibold flex items-center gap-1">
                                <Armchair className="w-3 h-3 text-primary" /> Reclining Seats
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-secondary/80 text-muted-foreground text-[10px] font-semibold flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-emerald-500" /> Live GPS
                              </span>
                            </div>

                            {intermediateCount > 0 && (
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleTripExpand(trip.id)}
                                className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer tabular-nums"
                              >
                                <ChevronDown
                                  className={cn(
                                    "w-3.5 h-3.5 transition-transform duration-200",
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

                        {/* Price & Action Box */}
                        <div className="flex sm:flex-col justify-between sm:items-end w-full lg:w-48 pt-4 lg:pt-0 border-t lg:border-t-0 lg:border-l lg:pl-6 border-border/60 gap-4 shrink-0">
                          <div className="lg:text-right">
                            <div className="text-[11px] font-semibold text-muted-foreground">
                              {minPrice === maxPrice ? "Seat Fare" : "Fares From"}
                            </div>
                            <div className="text-3xl font-black text-primary leading-tight tabular-nums">
                              ₹{minPrice}
                            </div>
                            <div className="text-[10px] text-muted-foreground tabular-nums">
                              {minPrice === maxPrice
                                ? "Taxes & fees included"
                                : `₹${minPrice} – ₹${maxPrice} · Taxes included`}
                            </div>
                          </div>
                          <div className="flex flex-row lg:flex-col gap-2 w-full sm:w-auto">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => navigate(`/track?tripId=${trip.id}`)}
                              className="rounded-xl text-xs font-bold h-10 w-full gap-1.5"
                            >
                              <Radio className="w-3.5 h-3.5 text-emerald-500" />
                              Live Radar
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => navigate(`/booking/${trip.id}`)}
                              disabled={availableSeats === 0 || isInactiveTrip}
                              className="rounded-xl font-bold text-xs gap-1.5 h-10 w-full"
                            >
                              <Armchair className="w-3.5 h-3.5" />
                              {isInactiveTrip
                                ? trip.status === "CANCELLED"
                                  ? "Cancelled"
                                  : "Completed"
                                : availableSeats === 0
                                  ? "Sold Out"
                                  : "Select Seat"}
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* Collapsible Stops Timeline Drawer */}
                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2, ease: EASE_OUT }}
                            className="overflow-hidden"
                          >
                            <div className="mt-4 pt-4 border-t border-dashed border-border space-y-3 bg-muted/20 p-4 rounded-2xl">
                              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-primary" /> Route Stops &amp; Distance
                              </div>
                              <div className="space-y-2 relative pl-3 before:absolute before:left-4 before:top-2 before:bottom-2 before:w-0.5 before:bg-border">
                                {routeStops.map((s, stopIdx) => {
                                  const isFirst = stopIdx === 0
                                  const isLast = stopIdx === routeStops.length - 1
                                  return (
                                    <div
                                      key={s.stopId || stopIdx}
                                      className="flex items-center gap-3 relative text-xs"
                                    >
                                      <div
                                        className={cn(
                                          "w-2.5 h-2.5 rounded-full z-10 shrink-0",
                                          isFirst
                                            ? "bg-emerald-500"
                                            : isLast
                                              ? "bg-rose-500"
                                              : "bg-primary"
                                        )}
                                      />
                                      <span
                                        className={cn(
                                          "font-semibold",
                                          isFirst || isLast
                                            ? "text-foreground"
                                            : "text-muted-foreground"
                                        )}
                                      >
                                        {s.stop?.name}
                                      </span>
                                      {s.distanceFromStart !== undefined && (
                                        <span className="text-[10px] text-muted-foreground font-mono tabular-nums">
                                          {s.distanceFromStart} km
                                        </span>
                                      )}
                                      {isFirst && (
                                        <Badge variant="outline" className="text-[9px] py-0 px-1">
                                          Origin
                                        </Badge>
                                      )}
                                      {isLast && (
                                        <Badge variant="outline" className="text-[9px] py-0 px-1">
                                          Destination
                                        </Badge>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </CardContent>
                  </Card>
                </motion.div>
              )
            })
          ) : (
            <div className="text-center py-16 bg-card border border-border rounded-3xl p-8 space-y-4">
              <Bus className="w-12 h-12 text-muted-foreground/50 mx-auto" />
              <div>
                <h3 className="text-lg font-bold">No coaches found for this filter</h3>
                <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
                  {dateStr
                    ? `No bookable departures match your selected route, time, or date (${dateStr}).`
                    : "No bookable coaches match the selected route or departure window."}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                {hiddenPastCount > 0 && !includePastTrips && (
                  <Button
                    variant="outline"
                    onClick={() => setIncludePastTrips(true)}
                    className="rounded-xl font-semibold tabular-nums"
                  >
                    Show {hiddenPastCount} Past Trip{hiddenPastCount === 1 ? "" : "s"}
                  </Button>
                )}
                {hasRouteOrFilters && (
                  <Button variant="outline" onClick={resetAllFilters} className="rounded-xl font-semibold">
                    Show All Routes
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
