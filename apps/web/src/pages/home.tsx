import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { motion } from "motion/react"
import { addDays, format, isSameDay } from "date-fns"
import {
  Armchair,
  ArrowLeftRight,
  ArrowRight,
  BatteryCharging,
  Bus,
  Calendar as CalendarIcon,
  Car,
  ChevronDown,
  Clock,
  Compass,
  Luggage,
  MapPin,
  Plane,
  QrCode,
  Radio,
  ThermometerSnowflake,
  Wifi,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent } from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { StopPicker } from "@/components/transit/stop-picker"
import { api } from "@/lib/axios"
import { EASE_OUT, TAB_SPRING, prefersReducedMotion } from "@/lib/motion"
import {
  extractOriginDestination,
  getOrderedStops,
  getTripLowestFare,
  type BusLocation,
  type Stop,
  type Trip,
} from "@/lib/routes"
import { cn } from "@/lib/utils"

const EXPRESS_CORRIDORS = [
  {
    from: "Majestic Terminal",
    to: "Whitefield IT Park",
    fromQuery: "Majestic",
    toQuery: "Whitefield",
    frequency: "Every 20 mins",
    tag: "Tech corridor",
    coachSpec: "Multi-axle AC recliner",
  },
  {
    from: "Electronic City",
    to: "Majestic City Center",
    fromQuery: "Electronic City",
    toQuery: "Majestic",
    frequency: "Every 25 mins",
    tag: "Express highway",
    coachSpec: "Air-suspension coach",
  },
  {
    from: "Mekhri Circle",
    to: "Kempegowda Int'l Airport",
    fromQuery: "Mekhri",
    toQuery: "Airport",
    frequency: "Hourly 24/7",
    tag: "Airport direct",
    coachSpec: "Priority aviation bay",
  },
] as const

const EXPERIENCE_PILLARS = [
  {
    icon: Radio,
    label: "Live telemetry",
    title: "1-second GPS radar",
    description:
      "Follow your coach's exact position, road speed, and forward-stop ETAs over WebSockets.",
  },
  {
    icon: Armchair,
    label: "Seat map",
    title: "Guaranteed reserved seating",
    description:
      "Pick your window, aisle, or front-row seat upfront with a 10-minute checkout hold.",
  },
  {
    icon: QrCode,
    label: "Boarding",
    title: "QR pass & PDF receipts",
    description:
      "Board directly at the coach door with scannable digital passes and instant invoices.",
  },
] as const

const CABIN_FEATURES = [
  { icon: BatteryCharging, label: "USB-C & AC power", detail: "At every seat" },
  { icon: Wifi, label: "Onboard Wi-Fi", detail: "Standard across fleet" },
  { icon: ThermometerSnowflake, label: "Dual-zone AC", detail: "Climate controlled" },
  { icon: Luggage, label: "Underfloor bays", detail: "Dedicated luggage" },
] as const

const BENCHMARK_ROWS = [
  {
    dimension: "Boarding & check-in",
    buzo: "15-min curbside bay departure",
    flight: "90–120 min security & bag drop",
    bus: "30–45 min terminal queue",
  },
  {
    dimension: "Seat selection",
    buzo: "Exact window or aisle seat map",
    flight: "Extra seat assignment fees",
    bus: "Unreserved or cramped pitch",
  },
  {
    dimension: "Live tracking",
    buzo: "1-sec WebSocket GPS radar",
    flight: "Gate status boards only",
    bus: "No real-time coach telemetry",
  },
  {
    dimension: "Power & Wi-Fi",
    buzo: "Wi-Fi + USB-C at every seat",
    flight: "Paid or unavailable short-haul",
    bus: "Shared or inactive outlets",
  },
  {
    dimension: "Fare transparency",
    buzo: "Upfront tiered fares, no hidden fees",
    flight: "Base fare + bag & booking fees",
    bus: "Variable peak surge pricing",
  },
] as const

const FAQ_ITEMS = [
  {
    q: "Can I choose my specific seat on the coach?",
    a: "Yes. Buzo features an interactive seat map where you select your exact window, aisle, or front-row seat before payment. Continuing to checkout places a 10-minute hold exclusively for your session.",
  },
  {
    q: "How does real-time coach radar work?",
    a: "Operating coaches stream GPS coordinates over WebSockets. Open Live radar from the header or any trip card to view live vehicle position, speed, and stop-by-stop ETAs.",
  },
  {
    q: "What amenities are included on board?",
    a: "Every Buzo coach includes climate-controlled AC, onboard Wi-Fi, individual USB-C power outlets, reclining seats, and dedicated luggage bays.",
  },
  {
    q: "Do I need a printed ticket to board?",
    a: "No. Present the digital QR boarding pass from My bookings on your phone at the coach door for instant verification.",
  },
] as const

function getStationSubtext(name: string): string {
  const lower = name.toLowerCase()
  if (lower.includes("airport") || lower.includes("kempegowda")) return "Aviation hub · Direct bay"
  if (lower.includes("majestic")) return "Central intercity terminal"
  if (lower.includes("whitefield")) return "Tech corridor terminal"
  if (lower.includes("electronic city")) return "South expressway station"
  if (lower.includes("mekhri")) return "North arterial express bay"
  if (lower.includes("hebbal")) return "Ring road interchange"
  if (lower.includes("sarjapur")) return "Tech district hub"
  return "Buzo terminal"
}

export function HomePage() {
  const navigate = useNavigate()
  const [source, setSource] = useState<string | null>(null)
  const [destination, setDestination] = useState<string | null>(null)
  const [date, setDate] = useState<Date | undefined>(new Date())
  const [dateOpen, setDateOpen] = useState(false)
  const [swapRotation, setSwapRotation] = useState(0)
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  const { data: stops } = useQuery<Stop[]>({
    queryKey: ["stops"],
    queryFn: async () => {
      const { data } = await api.get("/stops")
      return data
    },
  })

  const { data: trips, isLoading: tripsLoading } = useQuery<Trip[]>({
    queryKey: ["trips"],
    queryFn: async () => {
      const { data } = await api.get("/trips")
      return data
    },
  })

  const { data: busLocations } = useQuery<BusLocation[]>({
    queryKey: ["bus-locations"],
    queryFn: async () => {
      const { data } = await api.get("/buses/locations")
      return data
    },
  })

  const activeTrips = useMemo(() => {
    if (!Array.isArray(trips)) return []
    return trips
      .filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED")
      .sort(
        (a, b) =>
          new Date(a.departureTime).getTime() -
          new Date(b.departureTime).getTime()
      )
  }, [trips])

  const liveBusIds = useMemo(() => {
    const ids = new Set<string>()
    if (Array.isArray(busLocations)) {
      for (const loc of busLocations) {
        if (loc.busId) ids.add(loc.busId)
      }
    }
    return ids
  }, [busLocations])

  // Upcoming departures for the Swiss timetable hero preview (live coaches first, then chronological)
  const timetableRows = useMemo(() => {
    return [...activeTrips]
      .sort((a, b) => {
        const aLive = a.status === "IN_PROGRESS" || liveBusIds.has(a.busId) ? 1 : 0
        const bLive = b.status === "IN_PROGRESS" || liveBusIds.has(b.busId) ? 1 : 0
        if (aLive !== bLive) return bLive - aLive
        return (
          new Date(a.departureTime).getTime() -
          new Date(b.departureTime).getTime()
        )
      })
      .slice(0, 4)
  }, [activeTrips, liveBusIds])

  const reachableDestinations = useMemo(() => {
    const set = new Set<string>()
    if (!source || activeTrips.length === 0) return set
    for (const trip of activeTrips) {
      const ordered = getOrderedStops(trip)
      const originIdx = ordered.findIndex((s) => s.stopId === source)
      if (originIdx === -1) continue
      for (let i = originIdx + 1; i < ordered.length; i++) {
        if (ordered[i]?.stopId) set.add(ordered[i].stopId)
      }
    }
    return set
  }, [source, activeTrips])

  const reachableOrigins = useMemo(() => {
    const set = new Set<string>()
    if (!destination || activeTrips.length === 0) return set
    for (const trip of activeTrips) {
      const ordered = getOrderedStops(trip)
      const destIdx = ordered.findIndex((s) => s.stopId === destination)
      if (destIdx <= 0) continue
      for (let i = 0; i < destIdx; i++) {
        if (ordered[i]?.stopId) set.add(ordered[i].stopId)
      }
    }
    return set
  }, [destination, activeTrips])

  const corridorStats = useMemo(() => {
    return EXPRESS_CORRIDORS.map((corridor) => {
      const fromStop = stops?.find((s) =>
        s.name.toLowerCase().includes(corridor.fromQuery.toLowerCase())
      )
      const toStop = stops?.find((s) =>
        s.name.toLowerCase().includes(corridor.toQuery.toLowerCase())
      )

      const matchingTrips = activeTrips.filter((trip) => {
        const ordered = getOrderedStops(trip)
        const fromIdx = ordered.findIndex((s) =>
          fromStop
            ? s.stopId === fromStop.id
            : s.stop?.name
                .toLowerCase()
                .includes(corridor.fromQuery.toLowerCase())
        )
        const toIdx = ordered.findIndex((s) =>
          toStop
            ? s.stopId === toStop.id
            : s.stop?.name
                .toLowerCase()
                .includes(corridor.toQuery.toLowerCase())
        )
        return fromIdx !== -1 && toIdx !== -1 && fromIdx < toIdx
      })

      const lowestFare =
        matchingTrips.length > 0
          ? Math.min(...matchingTrips.map(getTripLowestFare))
          : 599

      const hasLiveCoach = matchingTrips.some(
        (t) => t.status === "IN_PROGRESS" || liveBusIds.has(t.busId)
      )

      const nextTrip = matchingTrips[0]

      return {
        ...corridor,
        fromStopId: fromStop?.id,
        toStopId: toStop?.id,
        departuresCount: matchingTrips.length,
        lowestFare,
        hasLiveCoach,
        nextDepartureLabel: nextTrip
          ? new Date(nextTrip.departureTime).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })
          : null,
      }
    })
  }, [stops, activeTrips, liveBusIds])

  const handleSwap = () => {
    if (!source && !destination) return
    setSource(destination)
    setDestination(source)
    setSwapRotation((prev) => prev + 180)
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (!source || !destination) {
      toast.error("Select both origin and destination terminals")
      return
    }
    if (source === destination) {
      toast.error("Origin and destination cannot be the same terminal")
      return
    }

    const params = new URLSearchParams({ source, destination })
    if (date) params.set("date", format(date, "yyyy-MM-dd"))
    navigate(`/search?${params.toString()}`)
  }

  const searchCorridorDirect = (
    fromStopId: string | undefined,
    toStopId: string | undefined,
    fromQuery: string,
    toQuery: string
  ) => {
    const sId =
      fromStopId ||
      stops?.find((item) =>
        item.name.toLowerCase().includes(fromQuery.toLowerCase())
      )?.id
    const dId =
      toStopId ||
      stops?.find((item) =>
        item.name.toLowerCase().includes(toQuery.toLowerCase())
      )?.id

    if (sId && dId) {
      const params = new URLSearchParams({ source: sId, destination: dId })
      if (date) params.set("date", format(date, "yyyy-MM-dd"))
      navigate(`/search?${params.toString()}`)
    } else {
      navigate("/search")
    }
  }

  const scrollToSearch = () => {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    })
  }

  const today = new Date()

  return (
    <div className="flex flex-col">
      {/* Swiss Rail Hero */}
      <section className="border-b border-border bg-background py-10 sm:py-14 lg:py-16">
        <div className="container mx-auto max-w-7xl space-y-8 px-4 sm:px-6">
          <div className="grid items-center gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
            {/* Left: Editorial Headline */}
            <motion.div
              initial={{ opacity: 0, transform: "translateY(8px)" }}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="space-y-4 text-left"
            >
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/70 px-3 py-1 text-xs font-medium text-foreground">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  {tripsLoading
                    ? "Loading schedules"
                    : liveBusIds.size > 0
                      ? `${liveBusIds.size} live`
                      : `${activeTrips.length} scheduled`}
                </span>
                <span className="text-muted-foreground">·</span>
                <span className="text-muted-foreground">
                  Bangalore express corridors
                </span>
              </div>

              <h1 className="max-w-2xl text-3xl font-extrabold tracking-tight text-foreground sm:text-5xl lg:leading-[1.06]">
                Precision intercity coaches, tracked to the second.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
                Reserve your exact seat on an interactive coach map, board with a
                QR pass, and follow live telemetry right to the stop.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  type="button"
                  onClick={() => navigate("/track")}
                  variant="outline"
                  className="rounded-xl text-xs font-semibold gap-1.5"
                >
                  <Radio className="h-3.5 w-3.5 text-success" />
                  Open live radar
                </Button>
                <Button
                  type="button"
                  onClick={() => navigate("/search")}
                  variant="ghost"
                  className="rounded-xl text-xs font-semibold gap-1.5 text-muted-foreground hover:text-foreground"
                >
                  View full timetable
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </motion.div>

            {/* Right: Live Swiss Timetable Preview Card */}
            <motion.div
              initial={{ opacity: 0, transform: "translateY(10px)" }}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              transition={{ duration: 0.24, delay: 0.04, ease: EASE_OUT }}
              className="card-luxe overflow-hidden rounded-2xl"
            >
              <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Clock className="h-3.5 w-3.5 text-primary-ink" />
                  Next departures
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {format(today, "EEE, MMM d")}
                </span>
              </div>

              {tripsLoading ? (
                <div className="divide-y divide-border p-4 space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between pt-3 first:pt-0"
                    >
                      <div className="space-y-1.5">
                        <div className="h-4 w-36 rounded bg-muted animate-pulse" />
                        <div className="h-3 w-24 rounded bg-muted/70 animate-pulse" />
                      </div>
                      <div className="h-5 w-14 rounded bg-muted animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : timetableRows.length > 0 ? (
                <div className="divide-y divide-border">
                  {timetableRows.map((trip) => {
                    const { origin, destination: dest } =
                      extractOriginDestination(trip)
                    const isLive =
                      trip.status === "IN_PROGRESS" ||
                      liveBusIds.has(trip.busId)
                    const depTime = new Date(trip.departureTime)
                    const timeLabel = !Number.isNaN(depTime.getTime())
                      ? depTime.toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "TBA"
                    const fare = getTripLowestFare(trip)

                    return (
                      <button
                        key={trip.id}
                        type="button"
                        onClick={() => navigate(`/booking/${trip.id}`)}
                        className="btn-tactile flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-secondary/60 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-semibold tabular-nums text-primary-ink shrink-0">
                              {timeLabel}
                            </span>
                            <span className="truncate text-sm font-semibold text-foreground">
                              {origin} → {dest}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                            <span className="font-mono">
                              {trip.bus?.number || "Coach"}
                            </span>
                            <span>·</span>
                            <span
                              className={cn(
                                "font-medium",
                                isLive ? "text-success" : "text-muted-foreground"
                              )}
                            >
                              {isLive
                                ? "Live GPS"
                                : trip.status === "IN_PROGRESS"
                                  ? "In progress"
                                  : trip.status.charAt(0) +
                                    trip.status.slice(1).toLowerCase().replace("_", " ")}
                            </span>
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground shrink-0">
                          ₹{fare}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {EXPRESS_CORRIDORS.map((corridor) => (
                    <button
                      key={corridor.tag}
                      type="button"
                      onClick={() =>
                        searchCorridorDirect(
                          undefined,
                          undefined,
                          corridor.fromQuery,
                          corridor.toQuery
                        )
                      }
                      className="btn-tactile flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-secondary/60 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-foreground">
                          {corridor.from} → {corridor.to}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {corridor.frequency} · {corridor.coachSpec}
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}
            </motion.div>
          </div>

          {/* Search Dock */}
          <Card className="card-luxe rounded-2xl shadow-md">
            <CardContent className="p-4 sm:p-6">
              <form onSubmit={handleSearch} className="space-y-4">
                <div className="grid items-center gap-2.5 md:grid-cols-[1fr_auto_1fr_1fr]">
                  <StopPicker
                    id="source"
                    label="Departure"
                    placeholder="Select origin terminal"
                    value={source}
                    stops={stops}
                    onChange={setSource}
                    icon={<MapPin className="h-4 w-4 text-primary-ink" />}
                    oppositeStopId={destination}
                    oppositeRoleLabel="Destination"
                    directReachableIds={reachableOrigins}
                    getSubtext={getStationSubtext}
                  />

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={handleSwap}
                      disabled={!source && !destination}
                      title="Swap origin and destination"
                      aria-label="Swap origin and destination terminals"
                      className="btn-tactile flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                    >
                      <motion.span
                        animate={{ rotate: swapRotation }}
                        transition={TAB_SPRING}
                        className="inline-flex items-center justify-center"
                      >
                        <ArrowLeftRight className="h-4 w-4" />
                      </motion.span>
                    </button>
                  </div>

                  <StopPicker
                    id="destination"
                    label="Destination"
                    placeholder="Select arrival terminal"
                    value={destination}
                    stops={stops}
                    onChange={setDestination}
                    icon={<Compass className="h-4 w-4 text-success" />}
                    oppositeStopId={source}
                    oppositeRoleLabel="Origin"
                    directReachableIds={reachableDestinations}
                    getSubtext={getStationSubtext}
                  />

                  <Popover open={dateOpen} onOpenChange={setDateOpen}>
                    <PopoverTrigger asChild>
                      <button
                        id="date"
                        type="button"
                        className={cn(
                          "btn-tactile flex h-14 w-full items-center justify-between rounded-xl border border-input bg-card px-3.5 text-left shadow-2xs hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer group",
                          dateOpen && "ring-2 ring-ring border-foreground/25"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                            <CalendarIcon className="h-4 w-4" />
                          </div>
                          <div className="flex min-w-0 flex-col">
                            <span className="text-xs font-medium leading-tight text-muted-foreground">
                              Journey date
                            </span>
                            <span
                              className={cn(
                                "mt-0.5 truncate font-mono text-sm font-semibold leading-tight tabular-nums",
                                date ? "text-foreground" : "text-muted-foreground"
                              )}
                            >
                              {date ? format(date, "EEE, MMM d") : "Any date"}
                            </span>
                          </div>
                        </div>
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:text-foreground",
                            dateOpen && "rotate-180"
                          )}
                        />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-auto rounded-xl border-border bg-popover p-0 shadow-xl"
                      align="start"
                    >
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={(selectedDate) => {
                          setDate(selectedDate)
                          setDateOpen(false)
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="flex flex-col items-stretch justify-between gap-3 border-t border-border pt-3.5 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-medium text-muted-foreground">
                      Quick date:
                    </span>
                    {[
                      { label: "Today", offset: 0 },
                      { label: "Tomorrow", offset: 1 },
                      { label: "In 3 days", offset: 3 },
                    ].map((preset) => {
                      const targetDate = addDays(today, preset.offset)
                      const isSelected = date ? isSameDay(date, targetDate) : false
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setDate(targetDate)}
                          className={cn(
                            "btn-tactile rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer",
                            isSelected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-secondary/70 text-foreground hover:bg-secondary"
                          )}
                        >
                          {preset.label}
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      onClick={() => setDate(undefined)}
                      className={cn(
                        "btn-tactile rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer",
                        !date
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-secondary/70 text-muted-foreground hover:bg-secondary hover:text-foreground"
                      )}
                    >
                      Any date
                    </button>
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    className="h-11 rounded-xl px-6 text-sm font-semibold gap-2 sm:w-auto"
                  >
                    <Bus className="h-4 w-4" />
                    Search coaches
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Express Corridors Grid */}
      <section className="border-b border-border bg-card/40 py-14 sm:py-16">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Express corridors
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Direct intercity routes with live GPS coverage and upfront fares.
              </p>
            </div>
            <Button
              variant="outline"
              className="self-start rounded-xl text-xs font-semibold gap-1.5 sm:self-auto"
              onClick={() => navigate("/search")}
            >
              All schedules
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {corridorStats.map((corridor) => (
              <Card
                key={corridor.tag}
                className="group card-luxe card-luxe-hover overflow-hidden rounded-2xl"
              >
                <CardContent className="flex h-full flex-col justify-between space-y-5 p-5">
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge variant="secondary" className="text-xs font-medium">
                          {corridor.tag}
                        </Badge>
                        {corridor.hasLiveCoach && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                              aria-hidden="true"
                            />
                            Live
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-base font-bold tabular-nums text-foreground">
                        From ₹{corridor.lowestFare}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-base font-bold text-foreground">
                      <span className="truncate">{corridor.from}</span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5" />
                      <span className="truncate">{corridor.to}</span>
                    </div>

                    <p className="mt-1 text-xs text-muted-foreground">
                      {corridor.coachSpec}
                    </p>
                  </div>

                  <div className="space-y-3 border-t border-border pt-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5 font-medium tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        {corridor.departuresCount > 0
                          ? `${corridor.departuresCount} departure${corridor.departuresCount === 1 ? "" : "s"}`
                          : corridor.frequency}
                      </span>
                      {corridor.nextDepartureLabel && (
                        <span className="font-mono font-semibold tabular-nums text-foreground">
                          Next {corridor.nextDepartureLabel}
                        </span>
                      )}
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full rounded-xl text-xs font-semibold gap-1.5"
                      onClick={() =>
                        searchCorridorDirect(
                          corridor.fromStopId,
                          corridor.toStopId,
                          corridor.fromQuery,
                          corridor.toQuery
                        )
                      }
                    >
                      View departures
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Experience Pillars */}
      <section className="border-b border-border bg-background py-14 sm:py-16">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-8 max-w-2xl space-y-1.5">
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Built for predictable travel
            </h2>
            <p className="text-sm text-muted-foreground">
              Live telemetry, exact seat holds, and paperless boarding across every route.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {EXPERIENCE_PILLARS.map((pillar) => {
              const Icon = pillar.icon
              return (
                <div
                  key={pillar.title}
                  className="card-luxe flex flex-col space-y-3 rounded-2xl p-5"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-primary/10 text-primary-ink">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-primary-ink">
                      {pillar.label}
                    </span>
                    <h3 className="text-base font-bold text-foreground">
                      {pillar.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {pillar.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-4 rounded-2xl border border-border bg-secondary/50 p-4 sm:grid-cols-4">
            {CABIN_FEATURES.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.label} className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0 text-primary-ink" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-foreground">
                      {item.label}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {item.detail}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Responsive Benchmark Comparison */}
      <section className="border-b border-border bg-card/30 py-14 sm:py-16">
        <div className="container mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mx-auto mb-8 max-w-2xl space-y-1.5 text-center">
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              How Buzo compares
            </h2>
            <p className="text-sm text-muted-foreground">
              Side-by-side against short-haul flights and standard commercial buses.
            </p>
          </div>

          {/* Mobile stacked cards (< md) — no forced horizontal scroll */}
          <div className="space-y-3 md:hidden">
            {BENCHMARK_ROWS.map((row) => (
              <div
                key={row.dimension}
                className="card-luxe rounded-2xl p-4 space-y-2.5"
              >
                <div className="text-sm font-bold text-foreground">
                  {row.dimension}
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-3 rounded-lg bg-primary/8 px-3 py-2 border border-primary/15">
                    <span className="font-semibold text-primary-ink shrink-0">
                      Buzo
                    </span>
                    <span className="text-right font-medium text-foreground">
                      {row.buzo}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-3">
                    <span className="text-muted-foreground shrink-0">Flights</span>
                    <span className="text-right text-muted-foreground">
                      {row.flight}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-3">
                    <span className="text-muted-foreground shrink-0">
                      Standard buses
                    </span>
                    <span className="text-right text-muted-foreground">
                      {row.bus}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table (md+) */}
          <div className="hidden overflow-hidden rounded-2xl border border-border bg-card shadow-xs md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/60">
                  <th className="p-4 text-xs font-semibold text-muted-foreground">
                    Dimension
                  </th>
                  <th className="border-x border-primary/15 bg-primary/6 p-4 font-bold text-foreground">
                    <div className="flex items-center gap-1.5">
                      <Bus className="h-4 w-4 text-primary-ink" />
                      <span>Buzo</span>
                    </div>
                  </th>
                  <th className="p-4 font-semibold text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Plane className="h-4 w-4" />
                      <span>Regional flights</span>
                    </div>
                  </th>
                  <th className="p-4 font-semibold text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Car className="h-4 w-4" />
                      <span>Standard buses</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {BENCHMARK_ROWS.map((row) => (
                  <tr key={row.dimension}>
                    <td className="p-4 font-medium text-foreground">
                      {row.dimension}
                    </td>
                    <td className="border-x border-primary/10 bg-primary/3 p-4 font-semibold text-foreground">
                      {row.buzo}
                    </td>
                    <td className="p-4 text-muted-foreground">{row.flight}</td>
                    <td className="p-4 text-muted-foreground">{row.bus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* FAQ (GPU grid-rows transition) */}
      <section className="container mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Frequently asked questions
          </h2>
        </div>

        <div className="space-y-2.5">
          {FAQ_ITEMS.map((faq, fIdx) => {
            const isOpen = openFaq === fIdx
            const panelId = `faq-panel-${fIdx}`
            return (
              <div
                key={faq.q}
                className="overflow-hidden rounded-2xl border border-border bg-card"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenFaq(isOpen ? null : fIdx)}
                  className="btn-tactile flex w-full items-center justify-between gap-4 p-4 sm:p-5 text-left text-sm font-semibold text-foreground hover:bg-secondary/40 cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                      isOpen && "rotate-180 text-foreground"
                    )}
                  />
                </button>
                <div
                  id={panelId}
                  role="region"
                  aria-hidden={!isOpen}
                  className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  )}
                >
                  <div className="overflow-hidden">
                    <div className="border-t border-border px-4 pb-4 pt-3 text-sm leading-relaxed text-muted-foreground sm:px-5 sm:pb-5">
                      {faq.a}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="border-t border-border bg-secondary/40 py-12">
        <div className="container mx-auto max-w-xl space-y-4 px-4 text-center sm:px-6">
          <h2 className="text-2xl font-bold tracking-tight text-foreground">
            Ready to book your next coach?
          </h2>
          <p className="text-sm text-muted-foreground">
            Browse upcoming departures and lock in your seat in under a minute.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <Button
              size="lg"
              className="h-11 rounded-xl px-6 text-sm font-semibold"
              onClick={() => navigate("/search")}
            >
              Browse schedules
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="h-11 rounded-xl px-6 text-sm font-semibold"
              onClick={scrollToSearch}
            >
              Back to search
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
