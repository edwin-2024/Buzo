import { memo, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { LayoutGroup, motion } from "motion/react"
import { io } from "socket.io-client"
import {
  AlertCircle,
  ArrowRight,
  Bus,
  Coffee,
  Gauge,
  Navigation,
  Radio,
  RotateCcw,
  Search,
  X,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/axios"
import { getSocketUrl } from "@/lib/env"
import { TAB_SPRING } from "@/lib/motion"
import {
  getOrderedStops,
  type BreakInfo,
  type BusLocation,
  type Trip,
} from "@/lib/routes"
import { cn } from "@/lib/utils"

interface BusLocationUpdatePayload {
  busId?: string
  location?: { lat: number; lng: number }
  speed?: number
  heading?: number
  lastUpdated?: string
}

type FleetFilter = "ALL" | "LIVE" | "SCHEDULED"
type BadgeState = "ON BREAK" | "LIVE" | "SCHEDULED"

interface FleetCardItem {
  trip: Trip
  hasGps: boolean
  speed: number
  badgeState: BadgeState
}

const LIVE_STALE_MS = 30 * 60 * 1000

function isLocationFresh(
  tripStatus: Trip["status"],
  updatedAt: string | undefined,
  nowMs: number
): boolean {
  if (tripStatus === "IN_PROGRESS") return true
  if (!updatedAt) return false
  const ts = new Date(updatedAt).getTime()
  return Number.isFinite(ts) && nowMs - ts < LIVE_STALE_MS
}

const FleetBusCard = memo(function FleetBusCard({
  item,
  onTrack,
}: {
  item: FleetCardItem
  onTrack: (tripId: string) => void
}) {
  const { trip, hasGps, speed, badgeState } = item
  const stops = useMemo(() => getOrderedStops(trip), [trip])
  const origin = stops[0]?.stop?.name
  const destination = stops[stops.length - 1]?.stop?.name
  const depDate = trip.departureTime ? new Date(trip.departureTime) : null

  return (
    <Card className="card-luxe card-luxe-hover flex flex-col justify-between overflow-hidden rounded-2xl">
      <CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-2">
          <Badge
            variant="outline"
            className="shrink-0 border-primary/25 bg-primary/10 font-mono text-xs font-semibold text-primary-ink"
          >
            {trip.bus?.number || "Coach"}
          </Badge>
          {badgeState === "LIVE" ? (
            <Badge
              variant="outline"
              className="shrink-0 gap-1.5 border-emerald-500/35 bg-emerald-500/12 text-xs font-semibold text-success"
            >
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                aria-hidden="true"
              />
              Live
            </Badge>
          ) : badgeState === "ON BREAK" ? (
            <Badge
              variant="outline"
              className="shrink-0 gap-1 border-amber-500/35 bg-amber-500/12 text-xs font-semibold text-warning"
            >
              <Coffee className="h-3 w-3" />
              On break
            </Badge>
          ) : (
            <Badge variant="secondary" className="shrink-0 text-xs font-medium">
              Scheduled
            </Badge>
          )}
        </div>

        <div className="min-w-0 space-y-1">
          <h3 className="truncate text-base font-bold text-foreground">
            {trip.route?.name || "Express route"}
          </h3>
          {origin && destination && (
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="truncate font-medium text-foreground/85">
                {origin}
              </span>
              <ArrowRight className="h-3 w-3 shrink-0 text-primary-ink" />
              <span className="truncate font-medium text-foreground/85">
                {destination}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-secondary/40 p-2.5 text-xs">
          <div>
            <span className="block text-muted-foreground">Departure</span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {depDate && !Number.isNaN(depDate.getTime())
                ? depDate.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "TBA"}
            </span>
          </div>
          <div>
            <span className="block text-muted-foreground">Speed</span>
            <span className="flex items-center gap-1 font-mono font-semibold tabular-nums text-foreground">
              <Gauge className="h-3 w-3 shrink-0 text-primary-ink" />
              {badgeState === "LIVE" || badgeState === "ON BREAK"
                ? hasGps
                  ? `${Math.round(speed)} km/h`
                  : "Tracking"
                : "Awaiting GPS"}
            </span>
          </div>
        </div>
      </CardContent>

      <div className="px-5 pb-5">
        <Button
          onClick={() => onTrack(trip.id)}
          className="w-full gap-1.5 rounded-xl text-xs font-semibold"
          variant={badgeState === "LIVE" ? "default" : "outline"}
        >
          <Navigation className="h-3.5 w-3.5" />
          Track live radar
        </Button>
      </div>
    </Card>
  )
})

const FILTER_TABS: { id: FleetFilter; label: string }[] = [
  { id: "ALL", label: "All coaches" },
  { id: "LIVE", label: "Live GPS" },
  { id: "SCHEDULED", label: "Scheduled" },
]

export function FleetRadarExplorer() {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState("")
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>("ALL")
  const [isSocketConnected, setIsSocketConnected] = useState(false)
  const [liveOverrides, setLiveOverrides] = useState<Record<string, BusLocation>>({})
  const [breakByBusId, setBreakByBusId] = useState<Record<string, boolean>>({})
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Tick every 15s so LIVE freshness badges update cleanly in real time
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])

  // Stop aggressive polling when Socket.IO is connected
  const {
    data: trips,
    isLoading: tripsLoading,
    isError: tripsError,
    refetch: refetchTrips,
  } = useQuery<Trip[]>({
    queryKey: ["fleet-trips"],
    queryFn: async () => {
      const { data } = await api.get("/trips")
      return data
    },
    refetchInterval: isSocketConnected ? false : 30_000,
  })

  const {
    data: locations,
    isLoading: locationsLoading,
    refetch: refetchLocations,
  } = useQuery<BusLocation[]>({
    queryKey: ["bus-locations"],
    queryFn: async () => {
      const { data } = await api.get("/buses/locations")
      return data
    },
    refetchInterval: isSocketConnected ? false : 15_000,
  })

  useEffect(() => {
    const socket = io(getSocketUrl(), {
      reconnectionAttempts: 5,
      timeout: 8000,
    })

    const joinFleet = () => {
      setIsSocketConnected(true)
      socket.emit("fleet:join")
    }

    const handleDisconnect = () => {
      setIsSocketConnected(false)
    }

    socket.on("connect", joinFleet)
    socket.on("disconnect", handleDisconnect)
    if (socket.connected) joinFleet()

    socket.on("bus-location-update", (payload: BusLocationUpdatePayload) => {
      if (!payload?.busId || !payload?.location) return
      const busId = payload.busId
      setLiveOverrides((prev) => ({
        ...prev,
        [busId]: {
          busId,
          latitude: payload.location!.lat,
          longitude: payload.location!.lng,
          speed: payload.speed ?? 0,
          heading: payload.heading ?? 0,
          updatedAt: payload.lastUpdated || new Date().toISOString(),
        },
      }))
    })

    socket.on("bus:break", (payload: BreakInfo) => {
      if (!payload?.busId) return
      setBreakByBusId((prev) => ({
        ...prev,
        [payload.busId]: Boolean(payload.onBreak),
      }))
    })

    return () => {
      socket.emit("fleet:leave")
      socket.off("connect", joinFleet)
      socket.off("disconnect", handleDisconnect)
      socket.off("bus-location-update")
      socket.off("bus:break")
      socket.disconnect()
    }
  }, [])

  const locationByBusId = useMemo(() => {
    const map = new Map<string, BusLocation>()
    if (Array.isArray(locations)) {
      for (const loc of locations) {
        if (loc?.busId) map.set(loc.busId, loc)
      }
    }
    for (const [busId, override] of Object.entries(liveOverrides)) {
      map.set(busId, { ...(map.get(busId) || {}), ...override })
    }
    return map
  }, [locations, liveOverrides])

  const allFleetItems = useMemo(() => {
    if (!Array.isArray(trips)) return [] as FleetCardItem[]

    return trips
      .filter((t) => t.status !== "CANCELLED" && t.status !== "COMPLETED")
      .map((trip): FleetCardItem => {
        const loc = locationByBusId.get(trip.busId)
        const isOnBreak = Boolean(breakByBusId[trip.busId])
        const hasGps = Boolean(
          loc && loc.latitude !== undefined && loc.longitude !== undefined
        )
        const isLive = hasGps && isLocationFresh(trip.status, loc?.updatedAt, nowMs)
        const badgeState: BadgeState = isOnBreak
          ? "ON BREAK"
          : isLive
            ? "LIVE"
            : "SCHEDULED"

        return {
          trip,
          hasGps,
          speed: typeof loc?.speed === "number" ? loc.speed : 0,
          badgeState,
        }
      })
  }, [trips, locationByBusId, breakByBusId, nowMs])

  const activeTrips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()

    return allFleetItems
      .filter((item) => {
        if (fleetFilter === "LIVE" && item.badgeState !== "LIVE") return false
        if (fleetFilter === "SCHEDULED" && item.badgeState !== "SCHEDULED") {
          return false
        }
        if (!q) return true
        const routeName = (item.trip.route?.name || "").toLowerCase()
        const busNum = (item.trip.bus?.number || "").toLowerCase()
        return routeName.includes(q) || busNum.includes(q)
      })
      .sort((a, b) => {
        const rank: Record<BadgeState, number> = {
          LIVE: 0,
          "ON BREAK": 1,
          SCHEDULED: 2,
        }
        if (rank[a.badgeState] !== rank[b.badgeState]) {
          return rank[a.badgeState] - rank[b.badgeState]
        }
        return (
          new Date(a.trip.departureTime).getTime() -
          new Date(b.trip.departureTime).getTime()
        )
      })
  }, [allFleetItems, searchQuery, fleetFilter])

  const fleetStats = useMemo(() => {
    let live = 0
    let onBreak = 0
    let scheduled = 0
    for (const item of allFleetItems) {
      if (item.badgeState === "LIVE") live += 1
      else if (item.badgeState === "ON BREAK") onBreak += 1
      else scheduled += 1
    }

    return {
      total: allFleetItems.length,
      live,
      onBreak,
      scheduled,
    }
  }, [allFleetItems])

  const handleTrackTrip = useMemo(
    () => (id: string) => navigate(`/track?tripId=${id}`),
    [navigate]
  )

  if (tripsLoading || locationsLoading) {
    return (
      <div className="container mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      </div>
    )
  }

  if (tripsError) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-16 text-center">
        <AlertCircle className="mx-auto h-11 w-11 text-destructive-ink" />
        <h2 className="text-2xl font-bold">Fleet radar unavailable</h2>
        <p className="text-sm text-muted-foreground">
          Unable to load active coach telemetry right now.
        </p>
        <Button
          onClick={() => {
            void refetchTrips()
            void refetchLocations()
          }}
          className="gap-2 rounded-xl"
        >
          <RotateCcw className="h-4 w-4" />
          Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="container mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-6">
      {/* Header */}
      <div className="card-luxe flex flex-col justify-between gap-4 rounded-2xl p-5 sm:p-6 md:flex-row md:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary-ink">
            <Radio
              className={cn(
                "h-4 w-4",
                isSocketConnected ? "text-success" : "text-warning"
              )}
            />
            {isSocketConnected ? "Live stream connected" : "Syncing fleet radar"}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Live fleet radar
          </h1>
          <p className="text-sm text-muted-foreground">
            Select a coach to view live GPS position, speed, and stop ETAs.
          </p>
        </div>

        <div
          className={cn(
            "grid gap-2.5 shrink-0 sm:flex",
            fleetStats.onBreak > 0 ? "grid-cols-2" : "grid-cols-3"
          )}
        >
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-center">
            <div className="font-mono text-lg font-extrabold leading-tight tabular-nums text-success">
              {fleetStats.live}
            </div>
            <div className="text-xs text-muted-foreground">Live</div>
          </div>
          {fleetStats.onBreak > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-center">
              <div className="font-mono text-lg font-extrabold leading-tight tabular-nums text-warning">
                {fleetStats.onBreak}
              </div>
              <div className="text-xs text-muted-foreground">On break</div>
            </div>
          )}
          <div className="rounded-xl border border-border bg-secondary px-3.5 py-2 text-center">
            <div className="font-mono text-lg font-extrabold leading-tight tabular-nums text-foreground">
              {fleetStats.scheduled}
            </div>
            <div className="text-xs text-muted-foreground">Scheduled</div>
          </div>
          <div className="rounded-xl border border-primary/25 bg-primary/10 px-3.5 py-2 text-center">
            <div className="font-mono text-lg font-extrabold leading-tight tabular-nums text-primary-ink">
              {fleetStats.total}
            </div>
            <div className="text-xs text-muted-foreground">Total</div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <LayoutGroup id="fleet-filter-group">
          <div
            role="tablist"
            aria-label="Filter coaches"
            className="flex flex-wrap gap-1 self-start rounded-xl border border-border bg-secondary/70 p-1"
          >
            {FILTER_TABS.map((tab) => {
              const isActive = fleetFilter === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFleetFilter(tab.id)}
                  className={cn(
                    "btn-tactile relative rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="fleet-filter-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-lg border border-border bg-card shadow-2xs"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by route or bus number..."
            aria-label="Filter coaches"
            className="h-10 rounded-xl bg-card pl-9 pr-8"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Fleet Grid */}
      {activeTrips.length === 0 ? (
        <Card className="rounded-2xl border border-dashed border-border bg-secondary/20">
          <CardContent className="space-y-3 p-12 text-center">
            <Bus className="mx-auto h-10 w-10 text-muted-foreground" />
            <h3 className="text-lg font-bold">No matching active trips</h3>
            <p className="mx-auto max-w-md text-sm text-muted-foreground">
              No active or upcoming coaches matched your filter.
            </p>
            <div className="flex justify-center gap-2 pt-2">
              {(searchQuery || fleetFilter !== "ALL") && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchQuery("")
                    setFleetFilter("ALL")
                  }}
                  className="rounded-xl"
                >
                  Reset filters
                </Button>
              )}
              <Button onClick={() => navigate("/search")} className="rounded-xl">
                Search trips
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activeTrips.map((item) => (
            <FleetBusCard
              key={item.trip.id}
              item={item}
              onTrack={handleTrackTrip}
            />
          ))}
        </div>
      )}
    </div>
  )
}
