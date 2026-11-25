import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { AnimatePresence, motion } from "motion/react"
import { addDays, format, isSameDay } from "date-fns"
import {
  Armchair,
  ArrowLeftRight,
  ArrowRight,
  BatteryCharging,
  Bus,
  Calendar as CalendarIcon,
  Car,
  Check,
  ChevronDown,
  Clock,
  Compass,
  Luggage,
  MapPin,
  Plane,
  QrCode,
  Radio,
  Search,
  ThermometerSnowflake,
  Wifi,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent } from "@/components/ui/card"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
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

interface BusLocation {
  busId: string
  latitude: number
  longitude: number
  speed?: number
  updatedAt?: string
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const
const SWAP_SPRING = { type: "spring" as const, duration: 0.35, bounce: 0.15 }

const QUICK_CORRIDORS = [
  {
    label: "Airport Direct",
    from: "Mekhri",
    to: "Airport",
  },
  {
    label: "Tech Corridor",
    from: "Majestic",
    to: "Whitefield",
  },
  {
    label: "Silicon Expressway",
    from: "Electronic City",
    to: "Majestic",
  },
] as const

const EXPRESS_CORRIDORS = [
  {
    from: "Majestic Terminal",
    to: "Whitefield IT Park",
    fromQuery: "Majestic",
    toQuery: "Whitefield",
    frequency: "Every 20 mins",
    tag: "Tech Corridor",
    coachSpec: "Multi-Axle AC Recliner",
  },
  {
    from: "Electronic City",
    to: "Majestic City Center",
    fromQuery: "Electronic City",
    toQuery: "Majestic",
    frequency: "Every 25 mins",
    tag: "Express Highway",
    coachSpec: "Air-Suspension Coach",
  },
  {
    from: "Mekhri Circle",
    to: "Kempegowda Int'l Airport",
    fromQuery: "Mekhri",
    toQuery: "Airport",
    frequency: "Hourly 24/7",
    tag: "Airport Direct",
    coachSpec: "Priority Aviation Bay",
  },
] as const

const EXPERIENCE_PILLARS = [
  {
    icon: Radio,
    eyebrow: "TELEMETRY",
    title: "1-second live GPS radar",
    description:
      "Track your coach's exact road position, speed, and stop-by-stop arrival ETAs over WebSockets.",
  },
  {
    icon: Armchair,
    eyebrow: "SEAT MAP",
    title: "Guaranteed reserved seating",
    description:
      "Pick your exact window, aisle, or front-row seat upfront with a 10-minute exclusive checkout hold.",
  },
  {
    icon: QrCode,
    eyebrow: "BOARDING",
    title: "15-min curbside & QR pass",
    description:
      "Board directly at dedicated express bays with instant optical QR passes and downloadable PDF invoices.",
  },
] as const

const CABIN_FEATURES = [
  { icon: BatteryCharging, label: "USB-C & AC Power", detail: "At every seat" },
  { icon: Wifi, label: "High-Speed Wi-Fi", detail: "Standard onboard" },
  { icon: ThermometerSnowflake, label: "Climate Control", detail: "Dual-zone AC" },
  { icon: Luggage, label: "Underfloor Bays", detail: "Dedicated storage" },
] as const

const FAQ_ITEMS = [
  {
    q: "Can I choose my specific seat on the coach?",
    a: "Yes. Buzo features an interactive seat map where you select your exact window, aisle, or front-row seat before payment. Selecting seats places a 10-minute hold exclusively for your session.",
  },
  {
    q: "How does real-time coach radar work?",
    a: "Operating coaches stream GPS coordinates once per second over WebSockets. Open Live Radar from the header or any trip card to view current vehicle location and live stop ETAs.",
  },
  {
    q: "What amenities are included on board?",
    a: "Every Buzo coach includes climate-controlled AC, onboard Wi-Fi, individual USB-C power outlets, reclining seats, and dedicated luggage storage bays.",
  },
  {
    q: "Do I need a printed ticket to board?",
    a: "No. Present the digital QR boarding pass from My Bookings on your phone at the coach door for instant verification.",
  },
] as const

function getStationSubtext(name: string): string {
  const lower = name.toLowerCase()
  if (lower.includes("airport") || lower.includes("kempegowda")) return "Aviation Hub · Direct Bay"
  if (lower.includes("majestic")) return "Central Intercity Terminal"
  if (lower.includes("whitefield")) return "Tech Corridor Terminal"
  if (lower.includes("electronic city")) return "South Expressway Station"
  if (lower.includes("mekhri")) return "North Arterial Express Bay"
  if (lower.includes("hebbal")) return "Ring Road Transit Interchange"
  if (lower.includes("sarjapur")) return "Tech District Hub"
  return "Buzo Executive Terminal"
}

function getOrderedStops(trip: Trip): RouteStop[] {
  const raw = trip.route?.stops || trip.route?.routeStops || []
  return [...raw].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

function getTripLowestFare(trip: Trip): number {
  const allSeats = Array.isArray(trip.seats) ? trip.seats : []
  const available = allSeats.filter((s) => s.status === "AVAILABLE")
  const seatList = available.length > 0 ? available : allSeats
  const prices =
    seatList.length > 0
      ? seatList.map((s) => resolveSeatPricing(s, s.seatNumber).price)
      : Array.from(
          { length: trip.bus?.capacity || 40 },
          (_, idx) => resolveSeatPricing(null, idx + 1).price
        )

  const lowest = Math.min(...prices)
  return Number.isFinite(lowest) ? lowest : 599
}

interface StationSelectorProps {
  id: string
  label: string
  placeholder: string
  value: string
  onChange: (id: string) => void
  stops: Stop[] | undefined
  icon: React.ReactNode
  oppositeStopId?: string
  oppositeRoleLabel?: string
  directReachableIds?: Set<string>
}

function StationSelector({
  id,
  label,
  placeholder,
  value,
  onChange,
  stops,
  icon,
  oppositeStopId,
  oppositeRoleLabel,
  directReachableIds,
}: StationSelectorProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")

  const selectedStop = useMemo(
    () => stops?.find((s) => s.id === value),
    [stops, value]
  )

  const orderedStops = useMemo(() => {
    if (!stops) return []
    const q = search.trim().toLowerCase()
    const matching = q ? stops.filter((s) => s.name.toLowerCase().includes(q)) : stops

    if (!directReachableIds || directReachableIds.size === 0) {
      return matching
    }

    return [...matching].sort((a, b) => {
      const aDirect = directReachableIds.has(a.id) ? 1 : 0
      const bDirect = directReachableIds.has(b.id) ? 1 : 0
      return bDirect - aDirect
    })
  }, [stops, search, directReachableIds])

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setSearch("")
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            "flex h-14 w-full items-center justify-between rounded-2xl border border-input bg-card px-4 text-left transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer shadow-2xs group",
            open && "ring-2 ring-ring border-foreground/30"
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
              {icon}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider leading-tight">
                {label}
              </span>
              <span
                className={cn(
                  "text-sm font-semibold truncate leading-tight mt-0.5",
                  selectedStop ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {selectedStop ? selectedStop.name : placeholder}
              </span>
            </div>
          </div>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
              open && "rotate-180"
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[320px] sm:w-[360px] p-2 rounded-2xl border-border bg-popover text-popover-foreground shadow-2xl"
        align="start"
      >
        <div className="relative mb-2">
          <Search className="absolute left-3 top-3 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search terminal by name..."
            className="h-9 w-full rounded-xl border border-input bg-background pl-9 pr-8 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            autoFocus
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Clear terminal search"
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
          {orderedStops.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No terminals found
            </div>
          ) : (
            orderedStops.map((stop) => {
              const isSelected = stop.id === value
              const isOpposite = stop.id === oppositeStopId
              const isDirect = Boolean(directReachableIds?.has(stop.id))

              return (
                <button
                  key={stop.id}
                  type="button"
                  disabled={isOpposite}
                  onClick={() => {
                    onChange(stop.id)
                    setOpen(false)
                    setSearch("")
                  }}
                  className={cn(
                    "flex w-full items-center justify-between p-2.5 rounded-xl text-left transition-colors duration-150",
                    isOpposite
                      ? "opacity-45 cursor-not-allowed bg-muted/30"
                      : isSelected
                        ? "bg-secondary text-foreground font-semibold cursor-pointer"
                        : "hover:bg-secondary/60 text-foreground cursor-pointer"
                  )}
                >
                  <div className="flex flex-col min-w-0 pr-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold truncate leading-tight">
                        {stop.name}
                      </span>
                      {isDirect && !isOpposite && (
                        <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                          Direct
                        </span>
                      )}
                      {isOpposite && oppositeRoleLabel && (
                        <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {oppositeRoleLabel}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground truncate mt-0.5">
                      {getStationSubtext(stop.name)}
                    </span>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function HomePage() {
  const navigate = useNavigate()
  const [source, setSource] = useState("")
  const [destination, setDestination] = useState("")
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

  const { data: trips } = useQuery<Trip[]>({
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
    if (!trips) return []
    return trips.filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED")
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

  // Origin-aware reachable destinations based on active route stop sequence
  const reachableDestinations = useMemo(() => {
    const set = new Set<string>()
    if (!source || activeTrips.length === 0) return set
    for (const trip of activeTrips) {
      const ordered = getOrderedStops(trip)
      const originIdx = ordered.findIndex((s) => s.stopId === source)
      if (originIdx === -1) continue
      for (let i = originIdx + 1; i < ordered.length; i++) {
        const stopId = ordered[i]?.stopId
        if (stopId) set.add(stopId)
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
        const stopId = ordered[i]?.stopId
        if (stopId) set.add(stopId)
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
            : s.stop?.name.toLowerCase().includes(corridor.fromQuery.toLowerCase())
        )
        const toIdx = ordered.findIndex((s) =>
          toStop
            ? s.stopId === toStop.id
            : s.stop?.name.toLowerCase().includes(corridor.toQuery.toLowerCase())
        )
        return fromIdx !== -1 && toIdx !== -1 && fromIdx < toIdx
      })

      const sortedByDep = [...matchingTrips].sort(
        (a, b) => new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime()
      )

      const lowestFare =
        matchingTrips.length > 0
          ? Math.min(...matchingTrips.map(getTripLowestFare))
          : 599

      const hasLiveCoach = matchingTrips.some(
        (t) => t.status === "IN_PROGRESS" || liveBusIds.has(t.busId)
      )

      const nextTrip = sortedByDep[0]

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

  const liveCoachCount = liveBusIds.size
  const scheduledDeparturesCount = activeTrips.length

  const telemetrySummary = useMemo(() => {
    if (liveCoachCount > 0 && scheduledDeparturesCount > 0) {
      return `${liveCoachCount} ${liveCoachCount === 1 ? "coach" : "coaches"} live · ${scheduledDeparturesCount} scheduled ${scheduledDeparturesCount === 1 ? "departure" : "departures"}`
    }
    if (scheduledDeparturesCount > 0) {
      return `${scheduledDeparturesCount} scheduled ${scheduledDeparturesCount === 1 ? "departure" : "departures"} across corridors`
    }
    if (liveCoachCount > 0) {
      return `${liveCoachCount} ${liveCoachCount === 1 ? "coach" : "coaches"} broadcasting live GPS`
    }
    return "Express intercity coach network active"
  }, [liveCoachCount, scheduledDeparturesCount])

  const handleSwap = () => {
    if (!source && !destination) return
    setSource(destination)
    setDestination(source)
    setSwapRotation((prev) => prev + 180)
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (!source || !destination) {
      toast.error("Please select both origin and destination terminals")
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

  const setDatePreset = (daysFromToday: number) => {
    setDate(addDays(new Date(), daysFromToday))
  }

  const fillCorridor = (fromQuery: string, toQuery: string) => {
    const s = stops?.find((item) =>
      item.name.toLowerCase().includes(fromQuery.toLowerCase())
    )
    const d = stops?.find((item) =>
      item.name.toLowerCase().includes(toQuery.toLowerCase())
    )
    if (s && d) {
      setSource(s.id)
      setDestination(d.id)
      window.scrollTo({ top: 0, behavior: "smooth" })
      toast.info(`Loaded corridor: ${s.name} → ${d.name}`, { duration: 1800 })
    } else {
      navigate("/search")
    }
  }

  const searchCorridorDirect = (
    fromStopId: string | undefined,
    toStopId: string | undefined,
    fromQuery: string,
    toQuery: string
  ) => {
    const sId =
      fromStopId ||
      stops?.find((item) => item.name.toLowerCase().includes(fromQuery.toLowerCase()))?.id
    const dId =
      toStopId ||
      stops?.find((item) => item.name.toLowerCase().includes(toQuery.toLowerCase()))?.id

    if (sId && dId) {
      const params = new URLSearchParams({ source: sId, destination: dId })
      if (date) params.set("date", format(date, "yyyy-MM-dd"))
      navigate(`/search?${params.toString()}`)
    } else {
      navigate("/search")
    }
  }

  const today = new Date()

  return (
    <div className="flex flex-col min-h-screen">
      {/* Hero Section */}
      <section className="relative w-full py-14 md:py-20 lg:py-24 overflow-hidden bg-background border-b border-border/60">
        <div className="container relative mx-auto px-4 sm:px-6">
          <div className="flex flex-col items-center space-y-7 text-center max-w-4xl mx-auto">
            {/* Live Network Pulse Pill */}
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-secondary/80 border border-border text-foreground text-xs font-medium shadow-2xs"
            >
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span className="font-mono text-[11px] font-semibold text-foreground tracking-wide">
                LIVE NETWORK
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground text-xs tabular-nums">
                {telemetrySummary}
              </span>
            </motion.div>

            {/* Main Headline */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.04, ease: EASE_OUT }}
              className="space-y-4"
            >
              <h1 className="text-4xl font-black tracking-tight sm:text-5xl md:text-6xl text-foreground leading-[1.06]">
                Precision intercity coaches, tracked to the second.
              </h1>
              <p className="mx-auto max-w-[600px] text-muted-foreground text-base sm:text-lg font-normal leading-relaxed">
                Reserve your exact seat online, board curbside in 15 minutes, and follow every coach live across Bangalore express corridors.
              </p>
            </motion.div>

            {/* Smart Transit Search Dock */}
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.26, delay: 0.08, ease: EASE_OUT }}
              className="w-full max-w-4xl mt-2"
            >
              <Card className="card-luxe rounded-3xl overflow-hidden shadow-xl">
                <CardContent className="p-5 sm:p-7 space-y-5">
                  <form onSubmit={handleSearch} className="space-y-5">
                    <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_1fr] items-center text-left relative">
                      {/* Departure Terminal */}
                      <StationSelector
                        id="source"
                        label="Departure Terminal"
                        placeholder="Select origin terminal"
                        value={source}
                        onChange={setSource}
                        stops={stops}
                        icon={<MapPin className="h-4 w-4 text-primary" />}
                        oppositeStopId={destination}
                        oppositeRoleLabel="Destination"
                        directReachableIds={reachableOrigins}
                      />

                      {/* Spring-Rotated Swap Button */}
                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          onClick={handleSwap}
                          disabled={!source && !destination}
                          title="Swap Origin & Destination"
                          aria-label="Swap origin and destination terminals"
                          className="h-10 w-10 rounded-full border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-[transform,background-color,border-color,color] duration-150 flex items-center justify-center cursor-pointer active:scale-[0.95] disabled:opacity-45 disabled:cursor-not-allowed shadow-2xs"
                        >
                          <motion.span
                            animate={{ rotate: swapRotation }}
                            transition={SWAP_SPRING}
                            className="inline-flex items-center justify-center"
                          >
                            <ArrowLeftRight className="h-4 w-4" />
                          </motion.span>
                        </button>
                      </div>

                      {/* Destination Terminal */}
                      <StationSelector
                        id="destination"
                        label="Destination Terminal"
                        placeholder="Select arrival terminal"
                        value={destination}
                        onChange={setDestination}
                        stops={stops}
                        icon={<Compass className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
                        oppositeStopId={source}
                        oppositeRoleLabel="Origin"
                        directReachableIds={reachableDestinations}
                      />

                      {/* Date Picker */}
                      <div className="relative">
                        <Popover open={dateOpen} onOpenChange={setDateOpen}>
                          <PopoverTrigger asChild>
                            <button
                              id="date"
                              type="button"
                              className={cn(
                                "flex h-14 w-full items-center justify-between rounded-2xl border border-input bg-card px-4 text-left transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer shadow-2xs group",
                                dateOpen && "ring-2 ring-ring border-foreground/30"
                              )}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
                                  <CalendarIcon className="h-4 w-4" />
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider leading-tight">
                                    Journey Date
                                  </span>
                                  <span
                                    className={cn(
                                      "text-sm font-semibold truncate leading-tight mt-0.5 tabular-nums",
                                      date ? "text-foreground" : "text-muted-foreground"
                                    )}
                                  >
                                    {date ? format(date, "EEE, MMM d") : "Flexible (Any date)"}
                                  </span>
                                </div>
                              </div>
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
                                  dateOpen && "rotate-180"
                                )}
                              />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent
                            className="w-auto p-0 rounded-2xl border-border bg-card shadow-2xl"
                            align="start"
                          >
                            <Calendar
                              mode="single"
                              selected={date}
                              onSelect={(selectedDate) => {
                                setDate(selectedDate)
                                setDateOpen(false)
                              }}
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                    </div>

                    {/* Date Quick Presets & Submit CTA */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-3 border-t border-border/60">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground text-[11px] font-medium mr-1">
                          Quick date:
                        </span>
                        {[
                          { label: "Today", offset: 0 },
                          { label: "Tomorrow", offset: 1 },
                          { label: "In 3 days", offset: 3 },
                        ].map((preset) => {
                          const targetDate = addDays(today, preset.offset)
                          const isSelectedPreset = date ? isSameDay(date, targetDate) : false
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => setDatePreset(preset.offset)}
                              className={cn(
                                "px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer",
                                isSelectedPreset
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-secondary/80 hover:bg-secondary text-foreground border-border/80"
                              )}
                            >
                              {preset.label}
                            </button>
                          )
                        })}
                        {date && (
                          <button
                            type="button"
                            onClick={() => setDate(undefined)}
                            className="px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                          >
                            Any date
                          </button>
                        )}
                      </div>

                      <Button
                        type="submit"
                        size="lg"
                        className="w-full sm:w-auto h-12 px-7 font-bold text-sm rounded-xl gap-2 cursor-pointer"
                      >
                        <Bus className="w-4 h-4" /> Search Coaches
                      </Button>
                    </div>
                  </form>

                  {/* Popular Route Fast-Links */}
                  {stops && stops.length > 0 && (
                    <div className="pt-3 border-t border-dashed border-border/60 flex flex-wrap items-center gap-2 text-xs text-left">
                      <span className="text-muted-foreground font-medium text-[11px]">
                        Quick corridors:
                      </span>
                      {QUICK_CORRIDORS.map((route) => {
                        const fromStop = stops.find((s) =>
                          s.name.toLowerCase().includes(route.from.toLowerCase())
                        )
                        const toStop = stops.find((s) =>
                          s.name.toLowerCase().includes(route.to.toLowerCase())
                        )
                        if (!fromStop || !toStop) return null
                        const isActiveCorridor =
                          source === fromStop.id && destination === toStop.id

                        return (
                          <button
                            key={route.label}
                            type="button"
                            onClick={() => {
                              setSource(fromStop.id)
                              setDestination(toStop.id)
                            }}
                            className={cn(
                              "px-3 py-1 rounded-full border text-[11px] font-medium transition-colors duration-150 text-left cursor-pointer",
                              isActiveCorridor
                                ? "bg-primary/10 text-primary border-primary/35 font-semibold"
                                : "bg-secondary hover:bg-accent text-foreground border-border"
                            )}
                          >
                            {route.label} ({fromStop.name} → {toStop.name})
                          </button>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Express Corridors Grid */}
      <section className="py-16 md:py-20 border-b border-border/60 bg-card/30">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-10 gap-4 text-left">
            <div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                Express Corridors
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Click a corridor to load it above, or jump straight to live departures.
              </p>
            </div>
            <Button
              variant="outline"
              className="self-start sm:self-auto font-semibold rounded-xl text-xs gap-1.5 cursor-pointer"
              onClick={() => navigate("/search")}
            >
              Explore All Schedules <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {corridorStats.map((corridor) => (
              <Card
                key={corridor.tag}
                className="group card-luxe card-luxe-hover rounded-3xl overflow-hidden text-left"
              >
                <CardContent className="p-6 flex flex-col justify-between h-full space-y-5">
                  <div>
                    <div className="flex justify-between items-center gap-2 mb-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge variant="secondary" className="text-[10px] font-semibold tracking-wide">
                          {corridor.tag}
                        </Badge>
                        {corridor.hasLiveCoach && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Live
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-bold text-foreground text-lg tracking-tight tabular-nums shrink-0">
                        From ₹{corridor.lowestFare}
                      </span>
                    </div>

                    <div className="font-bold text-base sm:text-lg text-foreground flex items-center gap-2 mt-2">
                      <span className="truncate">{corridor.from}</span>
                      <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
                      <span className="truncate">{corridor.to}</span>
                    </div>

                    <div className="text-xs text-muted-foreground font-normal mt-1">
                      {corridor.coachSpec}
                    </div>
                  </div>

                  <div className="space-y-3 pt-3 border-t border-border/60">
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        {corridor.departuresCount > 0
                          ? `${corridor.departuresCount} departure${corridor.departuresCount === 1 ? "" : "s"}`
                          : corridor.frequency}
                      </span>
                      {corridor.nextDepartureLabel && (
                        <span className="font-mono text-[11px] font-semibold text-foreground">
                          Next {corridor.nextDepartureLabel}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => fillCorridor(corridor.fromQuery, corridor.toQuery)}
                        className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline underline-offset-4 cursor-pointer transition-colors"
                      >
                        Fill search bar
                      </button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="rounded-xl text-xs font-semibold gap-1.5 shrink-0"
                        onClick={() =>
                          searchCorridorDirect(
                            corridor.fromStopId,
                            corridor.toStopId,
                            corridor.fromQuery,
                            corridor.toQuery
                          )
                        }
                      >
                        Search Corridor <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* The Transit Experience Showcase */}
      <section className="py-16 md:py-20 border-b border-border/60 bg-background">
        <div className="container mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10 text-left space-y-2">
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
              The Transit Experience
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Every departure combines live coach telemetry, guaranteed seat selection, and curbside boarding.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {EXPERIENCE_PILLARS.map((pillar) => {
              const Icon = pillar.icon
              return (
                <div
                  key={pillar.title}
                  className="flex flex-col p-6 rounded-3xl bg-card border border-border space-y-4 shadow-2xs text-left"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/15">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-mono font-semibold text-muted-foreground tracking-wider">
                      {pillar.eyebrow}
                    </span>
                    <h3 className="text-lg font-bold text-foreground">{pillar.title}</h3>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      {pillar.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Cabin Hardware Strip */}
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 p-5 rounded-2xl bg-secondary/50 border border-border text-left">
            {CABIN_FEATURES.map((item) => {
              const Icon = item.icon
              return (
                <div key={item.label} className="flex items-center gap-3">
                  <Icon className="w-4 h-4 text-primary shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-foreground">{item.label}</div>
                    <div className="text-[11px] text-muted-foreground">{item.detail}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Direct Benchmark Comparison Table */}
      <section className="py-16 md:py-20 border-b border-border/60 bg-card/20">
        <div className="container mx-auto px-4 sm:px-6 max-w-5xl">
          <div className="text-center max-w-2xl mx-auto mb-10 space-y-2">
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
              Direct Benchmark
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              How Buzo express coaches compare with short-haul flights and standard commercial buses.
            </p>
          </div>

          <div className="overflow-x-auto rounded-3xl border border-border bg-card shadow-xs">
            <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[600px]">
              <thead>
                <tr className="border-b border-border bg-secondary/50">
                  <th className="p-4 sm:p-5 font-semibold text-muted-foreground uppercase text-[10px] tracking-wider">
                    Travel Dimension
                  </th>
                  <th className="p-4 sm:p-5 font-bold text-foreground bg-primary/[0.06] border-x border-primary/15">
                    <div className="flex items-center gap-1.5">
                      <Bus className="w-4 h-4 text-primary" />
                      <span>Buzo Smart Transit</span>
                    </div>
                  </th>
                  <th className="p-4 sm:p-5 font-semibold text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Plane className="w-4 h-4 text-muted-foreground" />
                      <span>Regional Flights</span>
                    </div>
                  </th>
                  <th className="p-4 sm:p-5 font-semibold text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <Car className="w-4 h-4 text-muted-foreground" />
                      <span>Standard Buses</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 tabular-nums">
                <tr>
                  <td className="p-4 sm:p-5 font-medium text-foreground">Boarding &amp; check-in</td>
                  <td className="p-4 sm:p-5 font-semibold text-foreground bg-primary/[0.03] border-x border-primary/10">
                    15-min curbside bay departure
                  </td>
                  <td className="p-4 sm:p-5 text-muted-foreground">90–120 min security &amp; bag drop</td>
                  <td className="p-4 sm:p-5 text-muted-foreground">30–45 min terminal queue</td>
                </tr>
                <tr>
                  <td className="p-4 sm:p-5 font-medium text-foreground">Seat selection</td>
                  <td className="p-4 sm:p-5 font-semibold text-foreground bg-primary/[0.03] border-x border-primary/10">
                    Reserved window/aisle · interactive map
                  </td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Extra seat assignment fees</td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Unreserved or cramped pitch</td>
                </tr>
                <tr>
                  <td className="p-4 sm:p-5 font-medium text-foreground">Live tracking</td>
                  <td className="p-4 sm:p-5 font-semibold text-foreground bg-primary/[0.03] border-x border-primary/10">
                    1-sec WebSocket GPS radar
                  </td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Gate status boards only</td>
                  <td className="p-4 sm:p-5 text-muted-foreground">No real-time coach telemetry</td>
                </tr>
                <tr>
                  <td className="p-4 sm:p-5 font-medium text-foreground">Power &amp; Wi-Fi</td>
                  <td className="p-4 sm:p-5 font-semibold text-foreground bg-primary/[0.03] border-x border-primary/10">
                    Onboard Wi-Fi + USB-C at every seat
                  </td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Paid or unavailable short-haul</td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Shared or inactive outlets</td>
                </tr>
                <tr>
                  <td className="p-4 sm:p-5 font-medium text-foreground">Fare transparency</td>
                  <td className="p-4 sm:p-5 font-semibold text-foreground bg-primary/[0.03] border-x border-primary/10">
                    Tiered upfront pricing · no hidden fees
                  </td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Base fare + bag &amp; booking fees</td>
                  <td className="p-4 sm:p-5 text-muted-foreground">Variable peak surge pricing</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Interactive FAQ */}
      <section className="py-16 md:py-20 container mx-auto px-4 sm:px-6 max-w-3xl">
        <div className="text-center mb-10 space-y-2">
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
            Frequently asked questions
          </h2>
        </div>

        <div className="space-y-3">
          {FAQ_ITEMS.map((faq, fIdx) => {
            const isOpen = openFaq === fIdx
            return (
              <div
                key={faq.q}
                className="border border-border rounded-2xl bg-card overflow-hidden transition-colors duration-150"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : fIdx)}
                  className="w-full p-5 text-left font-semibold text-sm flex items-center justify-between gap-4 cursor-pointer hover:bg-secondary/40 transition-colors duration-150"
                >
                  <span className="text-foreground">{faq.q}</span>
                  <ChevronDown
                    className={cn(
                      "w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                      isOpen && "rotate-180 text-foreground"
                    )}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: EASE_OUT }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-5 pt-2 text-xs sm:text-sm text-muted-foreground leading-relaxed border-t border-border/40">
                        {faq.a}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </section>

      {/* Bottom CTA Banner */}
      <section className="py-14 bg-secondary/40 border-t border-border/60">
        <div className="container mx-auto px-4 sm:px-6 text-center space-y-4 max-w-xl">
          <h2 className="text-2xl sm:text-3xl font-black text-foreground tracking-tight">
            Ready to book your next coach?
          </h2>
          <p className="text-muted-foreground text-xs sm:text-sm leading-relaxed">
            Browse live express departures across Bangalore and lock in your seat in under a minute.
          </p>
          <div className="pt-1 flex justify-center gap-3">
            <Button
              size="lg"
              className="h-11 px-7 font-bold text-sm rounded-xl cursor-pointer"
              onClick={() => navigate("/search")}
            >
              Browse All Schedules
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
