import { useEffect, useState, useRef, useMemo } from "react"
import { useSearchParams, useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
} from "react-leaflet"
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import { io, type Socket } from "socket.io-client"
import { toast } from "sonner"
import {
  Navigation,
  Clock,
  Radio,
  ChevronLeft,
  AlertCircle,
  LocateFixed,
  AlertTriangle,
  Coffee,
  Bus,
  Gauge,
  ArrowRight,
  Search,
  RotateCcw,
  CheckCircle2,
  X,
} from "lucide-react"

import { api } from "@/lib/axios"
import { getSocketUrl } from "@/lib/socket"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Input } from "@/components/ui/input"

// Fix for default Leaflet marker icon paths
delete (L.Icon.Default.prototype as any)._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
})

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

// Custom animated pulsing Bus Icon using HTML DivIcon
const createBusDivIcon = (
  busNumber: string,
  isLive: boolean,
  isOnBreak: boolean = false
) => {
  const bgColor = isOnBreak ? "#d97706" : "#4f46e5"
  const ringColor = isOnBreak ? "#f59e0b" : "#4f46e5"
  const safeBusNumber = escapeHtml(busNumber)
  return L.divIcon({
    className: "custom-bus-marker",
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center;">
        <div style="
          position: absolute;
          top: -24px;
          background: ${isOnBreak ? "#78350f" : "#0f172a"};
          color: #fff;
          font-size: 10px;
          font-weight: 700;
          padding: 2px 6px;
          border-radius: 6px;
          white-space: nowrap;
          box-shadow: 0 2px 6px rgba(0,0,0,0.3);
          border: 1px solid rgba(255,255,255,0.2);
          display: flex;
          align-items: center;
          gap: 4px;
        ">
          ${safeBusNumber} ${isOnBreak ? "(PAUSED)" : ""}
        </div>
        <div style="
          width: 38px;
          height: 38px;
          background: ${bgColor};
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 3px solid #ffffff;
          box-shadow: 0 4px 12px ${
            isOnBreak ? "rgba(217, 119, 6, 0.45)" : "rgba(79, 70, 229, 0.45)"
          };
          position: relative;
        ">
          ${
            isOnBreak
              ? `
            <svg style="width: 18px; height: 18px; color: white;" fill="currentColor" viewBox="0 0 24 24">
              <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/>
            </svg>
          `
              : `
            <svg style="width: 20px; height: 20px; color: white;" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
              <path stroke-linecap="round" stroke-linejoin="round" d="M8 7h8m-8 4h8m-6 4h4m-8 6h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2zm2-2a1 1 0 100-2 1 1 0 000 2zm8 0a1 1 0 100-2 1 1 0 000 2z" />
            </svg>
          `
          }
        </div>
        ${
          isLive && !isOnBreak
            ? `
          <div style="
            position: absolute;
            width: 50px;
            height: 50px;
            border-radius: 50%;
            border: 2px solid ${ringColor};
            top: -6px;
            animation: pulse-ring 1.8s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
          "></div>
        `
            : ""
        }
      </div>
      <style>
        @keyframes pulse-ring {
          0% { transform: scale(0.65); opacity: 0.9; }
          100% { transform: scale(1.4); opacity: 0; }
        }
      </style>
    `,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  })
}

// Custom Stop Pin Icon
const createStopDivIcon = (
  order: number,
  isFirst: boolean,
  isLast: boolean
) => {
  const bg = isFirst ? "#10b981" : isLast ? "#ef4444" : "#1e293b"
  return L.divIcon({
    className: "custom-stop-marker",
    html: `
      <div style="
        width: 24px;
        height: 24px;
        background: ${bg};
        color: #ffffff;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 800;
        border: 2px solid #ffffff;
        box-shadow: 0 2px 6px rgba(0,0,0,0.25);
      ">
        ${order}
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

function MapController({ center }: { center: [number, number] }) {
  const map = useMap()
  useEffect(() => {
    map.panTo(center, { animate: true, duration: 1 })
  }, [center, map])
  return null
}

function MapFitBounds({
  points,
  tripKey,
}: {
  points: [number, number][]
  tripKey: string
}) {
  const map = useMap()
  const fittedTripRef = useRef<string | null>(null)

  useEffect(() => {
    if (fittedTripRef.current !== tripKey && points.length > 1) {
      const bounds = L.latLngBounds(points)
      map.fitBounds(bounds, { padding: [60, 60] })
      fittedTripRef.current = tripKey
    }
  }, [points, tripKey, map])

  return null
}

function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
) {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function calculateBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const phi1 = (lat1 * Math.PI) / 180
  const phi2 = (lat2 * Math.PI) / 180
  const dLambda = ((lon2 - lon1) * Math.PI) / 180
  const y = Math.sin(dLambda) * Math.cos(phi2)
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda)
  const theta = Math.atan2(y, x)
  return ((theta * 180) / Math.PI + 360) % 360
}

function angleDiffDegrees(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360
  return diff > 180 ? 360 - diff : diff
}

/**
 * Resolves the upcoming forward stop along an ordered route rather than picking
 * a stop that the coach has already passed.
 */
function resolveForwardNextStop(
  busLocation: { lat: number; lng: number },
  busHeading: number | null,
  busSpeed: number,
  validStops: any[]
): {
  nextStop: any | null
  nextStopIndex: number
  distanceToNextStop: number
  segmentProgress: number
} {
  if (validStops.length === 0) {
    return {
      nextStop: null,
      nextStopIndex: -1,
      distanceToNextStop: 0,
      segmentProgress: 0,
    }
  }

  if (validStops.length === 1) {
    const lat = parseFloat(validStops[0].stop.latitude)
    const lng = parseFloat(validStops[0].stop.longitude)
    return {
      nextStop: validStops[0],
      nextStopIndex: 0,
      distanceToNextStop: calculateDistance(
        busLocation.lat,
        busLocation.lng,
        lat,
        lng
      ),
      segmentProgress: 0,
    }
  }

  // 1. Project the bus position onto each consecutive route segment to find
  //    the active corridor segment (S_i -> S_{i+1}).
  let bestSegIdx = 0
  let bestSegT = 0
  let bestSegPerpDist = Infinity

  for (let i = 0; i < validStops.length - 1; i++) {
    const latA = parseFloat(validStops[i].stop.latitude)
    const lngA = parseFloat(validStops[i].stop.longitude)
    const latB = parseFloat(validStops[i + 1].stop.latitude)
    const lngB = parseFloat(validStops[i + 1].stop.longitude)

    const cosLat = Math.cos((((latA + latB) / 2) * Math.PI) / 180)
    const ax = lngA * cosLat
    const ay = latA
    const bx = lngB * cosLat
    const by = latB
    const px = busLocation.lng * cosLat
    const py = busLocation.lat

    const vx = bx - ax
    const vy = by - ay
    const lenSq = vx * vx + vy * vy

    const rawT = lenSq > 0 ? ((px - ax) * vx + (py - ay) * vy) / lenSq : 0
    const clampedT = Math.max(0, Math.min(1, rawT))

    const qLat = latA + clampedT * (latB - latA)
    const qLng = lngA + clampedT * (lngB - lngA)
    const perpDist = calculateDistance(
      busLocation.lat,
      busLocation.lng,
      qLat,
      qLng
    )

    if (perpDist < bestSegPerpDist) {
      bestSegPerpDist = perpDist
      bestSegIdx = i
      bestSegT = clampedT
    }
  }

  // 2. Also find closest stop for terminal arrival / heading verification
  let closestIdx = 0
  let closestDist = Infinity
  for (let i = 0; i < validStops.length; i++) {
    const lat = parseFloat(validStops[i].stop.latitude)
    const lng = parseFloat(validStops[i].stop.longitude)
    const d = calculateDistance(busLocation.lat, busLocation.lng, lat, lng)
    if (d < closestDist) {
      closestDist = d
      closestIdx = i
    }
  }

  // Default forward target on active segment (S_bestSegIdx -> S_{bestSegIdx+1})
  let nextStopIndex = bestSegIdx + 1
  let segmentProgress = bestSegT

  // If the bus hasn't departed the origin yet (very close to S_0 and t < 0.02 and stationary)
  if (bestSegIdx === 0 && bestSegT <= 0.02 && closestDist < 0.15 && busSpeed <= 2) {
    nextStopIndex = 0
    segmentProgress = 0
  } else if (
    closestIdx < validStops.length - 1 &&
    closestIdx >= nextStopIndex
  ) {
    // Verify whether closestIdx is behind the bus via heading or forward dot product
    const latC = parseFloat(validStops[closestIdx].stop.latitude)
    const lngC = parseFloat(validStops[closestIdx].stop.longitude)
    const latNext = parseFloat(validStops[closestIdx + 1].stop.latitude)
    const lngNext = parseFloat(validStops[closestIdx + 1].stop.longitude)

    const cosLat = Math.cos((latC * Math.PI) / 180)
    const forwardDot =
      (busLocation.lng - lngC) * cosLat * ((lngNext - lngC) * cosLat) +
      (busLocation.lat - latC) * (latNext - latC)

    let passedByHeading = false
    if (busHeading !== null && busSpeed > 5) {
      const bearingToClosest = calculateBearing(
        busLocation.lat,
        busLocation.lng,
        latC,
        lngC
      )
      passedByHeading = angleDiffDegrees(busHeading, bearingToClosest) > 95
    }

    if (forwardDot > 0 || passedByHeading || closestDist < 0.1) {
      nextStopIndex = closestIdx + 1
    } else {
      nextStopIndex = closestIdx
    }
  }

  nextStopIndex = Math.max(0, Math.min(validStops.length - 1, nextStopIndex))
  const nextStop = validStops[nextStopIndex]
  const nextLat = parseFloat(nextStop.stop.latitude)
  const nextLng = parseFloat(nextStop.stop.longitude)
  const distanceToNextStop = calculateDistance(
    busLocation.lat,
    busLocation.lng,
    nextLat,
    nextLng
  )

  return {
    nextStop,
    nextStopIndex,
    distanceToNextStop,
    segmentProgress,
  }
}

interface DelayInfo {
  delayMinutes: number
  reason?: string
  timestamp: string
}

interface BreakInfo {
  busId: string
  tripId?: string
  onBreak: boolean
  reason?: string
  timestamp: string
}

function FleetRadarExplorer() {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState("")
  const [fleetFilter, setFleetFilter] = useState<"ALL" | "LIVE" | "SCHEDULED">(
    "ALL"
  )
  const [liveOverrides, setLiveOverrides] = useState<Record<string, any>>({})
  const [breakByBusId, setBreakByBusId] = useState<Record<string, boolean>>({})

  const {
    data: trips,
    isLoading: tripsLoading,
    isError: tripsError,
    refetch: refetchTrips,
  } = useQuery({
    queryKey: ["fleet-trips"],
    queryFn: async () => {
      const { data } = await api.get("/trips")
      return data
    },
    refetchInterval: 30000,
  })

  const {
    data: locations,
    isLoading: locationsLoading,
    refetch: refetchLocations,
  } = useQuery({
    queryKey: ["bus-locations"],
    queryFn: async () => {
      const { data } = await api.get("/buses/locations")
      return data
    },
    refetchInterval: 15000,
  })

  useEffect(() => {
    const socket = io(getSocketUrl(), {
      reconnectionAttempts: 3,
      timeout: 8000,
    })

    const joinFleet = () => {
      socket.emit("fleet:join")
    }
    socket.on("connect", joinFleet)
    if (socket.connected) joinFleet()

    socket.on("bus-location-update", (payload: any) => {
      if (!payload?.busId || !payload?.location) return
      setLiveOverrides((prev) => ({
        ...prev,
        [payload.busId]: {
          busId: payload.busId,
          latitude: payload.location.lat,
          longitude: payload.location.lng,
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
      socket.off("bus-location-update")
      socket.off("bus:break")
      socket.disconnect()
    }
  }, [])

  const locationByBusId = useMemo(() => {
    const map = new Map<string, any>()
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

  const activeTrips = useMemo(() => {
    if (!Array.isArray(trips)) return []
    const q = searchQuery.trim().toLowerCase()

    return trips
      .filter(
        (t: any) => t.status !== "CANCELLED" && t.status !== "COMPLETED"
      )
      .map((trip: any) => {
        const loc = locationByBusId.get(trip.busId)
        const isOnBreak = Boolean(breakByBusId[trip.busId])
        const hasGps = Boolean(
          loc &&
            loc.latitude !== undefined &&
            loc.longitude !== undefined
        )
        const isLive =
          hasGps &&
          (trip.status === "IN_PROGRESS" ||
            (loc?.updatedAt &&
              Date.now() - new Date(loc.updatedAt).getTime() < 30 * 60 * 1000))

        const badgeState: "ON BREAK" | "LIVE" | "SCHEDULED" = isOnBreak
          ? "ON BREAK"
          : isLive
          ? "LIVE"
          : "SCHEDULED"

        return {
          trip,
          loc,
          speed: typeof loc?.speed === "number" ? loc.speed : 0,
          badgeState,
        }
      })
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
        const rank = { LIVE: 0, "ON BREAK": 1, SCHEDULED: 2 }
        if (rank[a.badgeState] !== rank[b.badgeState]) {
          return rank[a.badgeState] - rank[b.badgeState]
        }
        return (
          new Date(a.trip.departureTime).getTime() -
          new Date(b.trip.departureTime).getTime()
        )
      })
  }, [trips, locationByBusId, breakByBusId, searchQuery, fleetFilter])

  const fleetStats = useMemo(() => {
    const allActive = Array.isArray(trips)
      ? trips.filter(
          (t: any) => t.status !== "CANCELLED" && t.status !== "COMPLETED"
        )
      : []
    const liveCount = allActive.filter((t: any) => {
      const loc = locationByBusId.get(t.busId)
      return (
        loc &&
        (t.status === "IN_PROGRESS" ||
          (loc.updatedAt &&
            Date.now() - new Date(loc.updatedAt).getTime() < 30 * 60 * 1000))
      )
    }).length

    return {
      total: allActive.length,
      live: liveCount,
      scheduled: Math.max(0, allActive.length - liveCount),
    }
  }, [trips, locationByBusId])

  if (tripsLoading || locationsLoading) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-5xl space-y-6">
        <Skeleton className="h-24 w-full rounded-3xl" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-52 rounded-2xl" />
          ))}
        </div>
      </div>
    )
  }

  if (tripsError) {
    return (
      <div className="container mx-auto px-4 py-16 text-center max-w-md space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-2xl font-bold">Fleet Radar Unavailable</h2>
        <p className="text-sm text-muted-foreground">
          Unable to load active coach telemetry right now.
        </p>
        <Button
          onClick={() => {
            refetchTrips()
            refetchLocations()
          }}
          className="gap-2 rounded-xl"
        >
          <RotateCcw className="w-4 h-4" /> Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-6xl space-y-6">
      {/* Header Banner */}
      <div className="bg-card border rounded-3xl p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
            <Radio className="w-4 h-4 text-emerald-500 animate-pulse" />
            Live Fleet Radar Explorer
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Active &amp; Upcoming Coaches
          </h1>
          <p className="text-sm text-muted-foreground">
            Select any coach below to inspect live GPS telemetry, speed, and
            forward-stop ETAs.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 tabular-nums">
          <div className="px-3.5 py-2 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-center">
            <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 leading-tight">
              {fleetStats.live}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Live GPS
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-2xl bg-secondary border border-border text-center">
            <div className="text-lg font-black text-foreground leading-tight">
              {fleetStats.scheduled}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Scheduled
            </div>
          </div>
          <div className="px-3.5 py-2 rounded-2xl bg-primary/10 border border-primary/20 text-center">
            <div className="text-lg font-black text-primary leading-tight">
              {fleetStats.total}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Active Trips
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 bg-muted/60 p-1 rounded-2xl border self-start">
          {(
            [
              { id: "ALL", label: "All Coaches" },
              { id: "LIVE", label: "Live Telemetry" },
              { id: "SCHEDULED", label: "Scheduled" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFleetFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                fleetFilter === tab.id
                  ? "bg-background text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by route or bus number..."
            className="pl-9 pr-8 h-9 rounded-xl text-xs bg-card"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Fleet Grid */}
      {activeTrips.length === 0 ? (
        <Card className="border-dashed border-2 bg-muted/5">
          <CardContent className="p-12 text-center space-y-3">
            <Bus className="w-10 h-10 text-muted-foreground mx-auto" />
            <h3 className="text-lg font-bold">No matching active trips</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              No active or upcoming coaches matched your filter. Try viewing all
              schedules or searching for a route.
            </p>
            <div className="flex justify-center gap-2 pt-2">
              {searchQuery || fleetFilter !== "ALL" ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchQuery("")
                    setFleetFilter("ALL")
                  }}
                >
                  Reset Filters
                </Button>
              ) : null}
              <Button onClick={() => navigate("/search")}>
                Search Trips
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {activeTrips.map(({ trip, loc, speed, badgeState }) => {
            const stops = Array.isArray(trip.route?.stops)
              ? [...trip.route.stops].sort(
                  (a: any, b: any) => (a.order ?? 0) - (b.order ?? 0)
                )
              : []
            const origin = stops[0]?.stop?.name
            const destination = stops[stops.length - 1]?.stop?.name
            const depDate = trip.departureTime
              ? new Date(trip.departureTime)
              : null

            return (
              <Card
                key={trip.id}
                className="card-luxe card-luxe-hover rounded-2xl overflow-hidden flex flex-col justify-between"
              >
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="font-mono font-bold text-xs bg-primary/5 text-primary border-primary/20 shrink-0"
                    >
                      {trip.bus?.number || "COACH"}
                    </Badge>
                    {badgeState === "LIVE" ? (
                      <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-bold text-[10px] gap-1.5 shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        LIVE
                      </Badge>
                    ) : badgeState === "ON BREAK" ? (
                      <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-bold text-[10px] gap-1 shrink-0">
                        <Coffee className="w-3 h-3" /> ON BREAK
                      </Badge>
                    ) : (
                      <Badge
                        variant="secondary"
                        className="font-bold text-[10px] uppercase shrink-0"
                      >
                        SCHEDULED
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1 min-w-0">
                    <h3 className="font-extrabold text-base text-foreground truncate">
                      {trip.route?.name || "Express Route"}
                    </h3>
                    {origin && destination && (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
                        <span className="truncate font-medium text-foreground/80">
                          {origin}
                        </span>
                        <ArrowRight className="w-3 h-3 text-primary shrink-0" />
                        <span className="truncate font-medium text-foreground/80">
                          {destination}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-muted/30 border text-xs">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                        Departure
                      </span>
                      <span className="font-bold tabular-nums">
                        {depDate && !Number.isNaN(depDate.getTime())
                          ? depDate.toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "TBA"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                        Live Speed
                      </span>
                      <span className="font-bold tabular-nums flex items-center gap-1">
                        <Gauge className="w-3 h-3 text-primary" />
                        {loc ? `${Math.round(speed)} km/h` : "Awaiting GPS"}
                      </span>
                    </div>
                  </div>
                </CardContent>

                <div className="px-5 pb-5">
                  <Button
                    onClick={() => navigate(`/track?tripId=${trip.id}`)}
                    className="w-full rounded-xl font-bold text-xs gap-1.5"
                    variant={badgeState === "LIVE" ? "default" : "outline"}
                  >
                    <Navigation className="w-3.5 h-3.5" /> Track Live Radar
                  </Button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function TrackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const tripId = searchParams.get("tripId")

  const [busLocation, setBusLocation] = useState<{
    lat: number
    lng: number
  } | null>(null)
  const [busSpeed, setBusSpeed] = useState<number>(0)
  const [busHeading, setBusHeading] = useState<number | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [isSocketConnected, setIsSocketConnected] = useState(false)
  const [followBus, setFollowBus] = useState(true)
  const [delayInfo, setDelayInfo] = useState<DelayInfo | null>(null)
  const [isOnBreak, setIsOnBreak] = useState(false)
  const [breakInfo, setBreakInfo] = useState<BreakInfo | null>(null)

  const {
    data: trip,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["trip", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}`)
      return data
    },
    enabled: !!tripId,
  })

  // Reset telemetry state when switching trips
  useEffect(() => {
    setBusLocation(null)
    setBusSpeed(0)
    setBusHeading(null)
    setLastUpdated(null)
    setDelayInfo(null)
    setIsOnBreak(false)
    setBreakInfo(null)
  }, [tripId])

  // Fetch initial bus location + speed + heading
  useEffect(() => {
    if (!trip?.busId) return
    api
      .get(`/buses/${trip.busId}/location`)
      .then((res) => {
        if (
          res.data &&
          res.data.latitude !== undefined &&
          res.data.longitude !== undefined
        ) {
          setBusLocation({
            lat: parseFloat(res.data.latitude),
            lng: parseFloat(res.data.longitude),
          })
          setBusSpeed(
            typeof res.data.speed === "number" ? res.data.speed : 0
          )
          setBusHeading(
            typeof res.data.heading === "number" ? res.data.heading : null
          )
          setLastUpdated(new Date(res.data.updatedAt || Date.now()))
        }
      })
      .catch(console.error)
  }, [trip?.busId])

  // Setup Real-time Socket.IO connection
  useEffect(() => {
    if (!tripId || !trip?.busId) return

    const socket: Socket = io(getSocketUrl(), {
      reconnectionAttempts: 5,
      timeout: 10000,
    })

    socket.on("connect", () => {
      setIsSocketConnected(true)
      socket.emit("bus:join", trip.busId)
    })

    socket.on("disconnect", () => {
      setIsSocketConnected(false)
    })

    socket.on("bus:location", (data: any) => {
      if (
        data &&
        data.latitude !== undefined &&
        data.longitude !== undefined
      ) {
        setBusLocation({
          lat: parseFloat(data.latitude),
          lng: parseFloat(data.longitude),
        })
        if (typeof data.speed === "number") {
          setBusSpeed(data.speed)
        }
        if (typeof data.heading === "number") {
          setBusHeading(data.heading)
        }
        setLastUpdated(new Date(data.updatedAt || Date.now()))
      }
    })

    socket.on("bus:delay", (data: DelayInfo) => {
      if (data && typeof data.delayMinutes === "number") {
        setDelayInfo(data)
        if (data.delayMinutes > 0) {
          toast.warning(`Bus Delay Alert: +${data.delayMinutes} mins`, {
            description: data.reason || "Traffic delay reported on route.",
            duration: 8000,
          })
        } else {
          toast.success("Schedule Update: Bus is back on time!", {
            duration: 5000,
          })
        }
      }
    })

    socket.on("bus:break", (data: BreakInfo) => {
      if (data && typeof data.onBreak === "boolean") {
        setIsOnBreak(data.onBreak)
        setBreakInfo(data.onBreak ? data : null)
        if (data.onBreak) {
          toast.warning("Driver is on a rest break", {
            description: data.reason || "Bus is temporarily paused.",
            duration: 8000,
          })
        } else {
          toast.success("Trip resumed: Bus is back on route!", {
            duration: 5000,
          })
        }
      }
    })

    return () => {
      socket.emit("bus:leave", trip.busId)
      socket.off("bus:location")
      socket.off("bus:delay")
      socket.off("bus:break")
      socket.disconnect()
    }
  }, [tripId, trip?.busId])

  if (!tripId) {
    return <FleetRadarExplorer />
  }

  if (isLoading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Skeleton className="h-12 w-full mb-4 rounded-xl" />
        <Skeleton className="h-[600px] w-full rounded-2xl" />
      </div>
    )
  }

  if (isError || !trip) {
    return (
      <div className="container mx-auto px-4 py-16 text-center max-w-md space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-2xl font-bold">
          {isError ? "Unable to Load Trip Telemetry" : "Trip Not Found"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {isError
            ? "Could not connect to trip telemetry service."
            : "This trip may have been removed or is no longer available."}
        </p>
        <div className="flex justify-center gap-3">
          {isError && (
            <Button onClick={() => refetch()} className="gap-2 rounded-xl">
              <RotateCcw className="w-4 h-4" /> Retry
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => navigate("/track")}
            className="rounded-xl"
          >
            View All Fleet Radar
          </Button>
        </div>
      </div>
    )
  }

  const routeStops = trip.route?.stops || trip.route?.routeStops || []
  const sortedStops = [...routeStops].sort(
    (a: any, b: any) => (a.order || 0) - (b.order || 0)
  )
  const validStops = sortedStops.filter(
    (s: any) => s.stop?.latitude && s.stop?.longitude
  )

  const routePoints: [number, number][] = validStops.map((s: any) => [
    parseFloat(s.stop.latitude),
    parseFloat(s.stop.longitude),
  ])

  const center: [number, number] =
    busLocation && followBus
      ? [busLocation.lat, busLocation.lng]
      : routePoints.length > 0
      ? routePoints[0]
      : [12.9716, 77.5946]

  // Effective speed for ETA: live speed when > 5 km/h, fallback 35 km/h
  const effectiveSpeedKmh = busSpeed > 5 ? busSpeed : 35

  const { nextStop, nextStopIndex, distanceToNextStop, segmentProgress } =
    busLocation && validStops.length > 0
      ? resolveForwardNextStop(busLocation, busHeading, busSpeed, validStops)
      : {
          nextStop: null,
          nextStopIndex: -1,
          distanceToNextStop: 0,
          segmentProgress: 0,
        }

  const estimatedMinutes = nextStop
    ? Math.max(1, Math.round((distanceToNextStop / effectiveSpeedKmh) * 60))
    : 0

  const totalDistance =
    sortedStops.length > 0
      ? sortedStops[sortedStops.length - 1]?.distanceFromStart || 0
      : 0

  let progressPercent = 0
  if (totalDistance > 0 && nextStopIndex >= 0) {
    if (nextStopIndex === 0) {
      progressPercent = 0
    } else {
      const prevDist = validStops[nextStopIndex - 1]?.distanceFromStart ?? 0
      const nextDist = validStops[nextStopIndex]?.distanceFromStart ?? prevDist
      const coveredDist =
        prevDist + Math.max(0, nextDist - prevDist) * segmentProgress
      progressPercent = Math.min(
        100,
        Math.max(0, Math.round((coveredDist / totalDistance) * 100))
      )
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-64px)] overflow-hidden">
      {/* Top Banner Control Bar */}
      <div className="bg-background/95 backdrop-blur border-b p-4 px-4 sm:px-6 shadow-sm z-20">
        <div className="container mx-auto flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="outline"
              size="icon"
              onClick={() => navigate("/track")}
              title="Back to Fleet Radar"
              className="rounded-xl shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="bg-primary/5 text-primary border-primary/20 font-bold shrink-0"
                >
                  {trip.bus?.number || "Coach"}
                </Badge>
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                  {trip.route?.name || "Live Route"}
                </h1>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                <span className="flex items-center gap-1">
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      isSocketConnected
                        ? "text-emerald-500 animate-pulse"
                        : "text-amber-500"
                    }`}
                  />
                  {isSocketConnected
                    ? "Real-time Telemetry Active"
                    : "Connecting to Bus..."}
                </span>
                <span>•</span>
                {busLocation && (
                  <>
                    <span className="font-semibold text-foreground flex items-center gap-1 tabular-nums">
                      <Gauge className="w-3.5 h-3.5 text-primary" />
                      {Math.round(busSpeed)} km/h
                    </span>
                    <span>•</span>
                  </>
                )}
                {isOnBreak ? (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                    <Coffee className="w-3.5 h-3.5" /> Driver on Rest Break
                  </span>
                ) : lastUpdated ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                    Updated {lastUpdated.toLocaleTimeString()}
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    Waiting for initial GPS fix
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-auto shrink-0">
            <Button
              variant={followBus ? "default" : "outline"}
              size="sm"
              onClick={() => setFollowBus(!followBus)}
              className="rounded-xl font-semibold gap-1.5"
            >
              <LocateFixed className="w-4 h-4" />
              {followBus ? "Locked to Bus" : "Free Pan"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/booking/${tripId}`)}
              className="rounded-xl"
            >
              Seat Map
            </Button>
          </div>
        </div>
      </div>

      {/* Rest Break Banner */}
      {isOnBreak && (
        <div className="bg-amber-100 dark:bg-amber-950/60 border-b border-amber-300 dark:border-amber-700 px-6 py-2.5 flex items-center justify-between text-amber-900 dark:text-amber-200 text-sm font-medium z-10">
          <div className="flex items-center gap-2">
            <Coffee className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 animate-pulse" />
            <span>
              <strong>Driver on Break:</strong> Coach is temporarily paused{" "}
              {breakInfo?.reason ? `(${breakInfo.reason})` : "for a rest break"}
              . Telemetry will resume shortly.
            </span>
          </div>
          {breakInfo?.timestamp && (
            <span className="text-xs text-amber-700 dark:text-amber-400 font-mono tabular-nums">
              {new Date(breakInfo.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
      )}

      {/* Delay Notification Banner */}
      {delayInfo && delayInfo.delayMinutes > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-6 py-2.5 flex items-center justify-between text-amber-900 dark:text-amber-200 text-sm font-medium z-10">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Trip Delayed:</strong> Expected +{delayInfo.delayMinutes}{" "}
              mins delay {delayInfo.reason ? `(${delayInfo.reason})` : ""}
            </span>
          </div>
          <span className="text-xs text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            {new Date(delayInfo.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      )}

      {/* Interactive Live Map Viewport */}
      <div className="flex-1 relative w-full h-full">
        <MapContainer
          center={center}
          zoom={13}
          scrollWheelZoom={true}
          style={{ height: "100%", width: "100%" }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapFitBounds points={routePoints} tripKey={tripId} />

          {followBus && busLocation && (
            <MapController center={[busLocation.lat, busLocation.lng]} />
          )}

          {routePoints.length > 1 && (
            <>
              <Polyline
                positions={routePoints}
                color="#312e81"
                weight={8}
                opacity={0.3}
              />
              <Polyline
                positions={routePoints}
                color="#4f46e5"
                weight={5}
                opacity={0.85}
              />
            </>
          )}

          {sortedStops.map((s: any, idx: number) => {
            if (!s.stop?.latitude || !s.stop?.longitude) return null
            const lat = parseFloat(s.stop.latitude)
            const lng = parseFloat(s.stop.longitude)
            const isFirst = idx === 0
            const isLast = idx === sortedStops.length - 1

            const distFromBus = busLocation
              ? calculateDistance(busLocation.lat, busLocation.lng, lat, lng)
              : null
            const etaFromBus =
              distFromBus !== null
                ? Math.max(
                    1,
                    Math.round((distFromBus / effectiveSpeedKmh) * 60)
                  )
                : null

            return (
              <Marker
                key={s.stopId || idx}
                position={[lat, lng]}
                icon={createStopDivIcon(s.order || idx + 1, isFirst, isLast)}
              >
                <Popup className="custom-stop-popup">
                  <div className="p-1 min-w-[160px]">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>
                        {isFirst
                          ? "Origin Station"
                          : isLast
                          ? "Final Destination"
                          : `Stop ${s.order || idx + 1}`}
                      </span>
                      {s.distanceFromStart !== undefined && (
                        <span className="font-mono text-[9px] tabular-nums">
                          {s.distanceFromStart} km
                        </span>
                      )}
                    </div>
                    <div className="font-extrabold text-sm text-foreground mt-0.5">
                      {s.stop.name}
                    </div>
                    {etaFromBus !== null && (
                      <div className="text-xs text-primary font-semibold mt-1.5 pt-1 border-t flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" /> ~{etaFromBus} min away (
                        {distFromBus?.toFixed(1)} km)
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            )
          })}

          {busLocation && (
            <Marker
              position={[busLocation.lat, busLocation.lng]}
              icon={createBusDivIcon(
                trip.bus?.number || "BUS",
                isSocketConnected,
                isOnBreak
              )}
              zIndexOffset={1000}
            >
              <Popup>
                <div className="p-1">
                  <div className="text-xs font-bold uppercase text-primary">
                    Live Bus Telemetry
                  </div>
                  <div className="font-black text-base flex items-center gap-2">
                    {trip.bus?.number}
                    {isOnBreak && (
                      <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                        ON BREAK
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Speed: {Math.round(busSpeed)} km/h
                    <br />
                    Latitude: {busLocation.lat.toFixed(4)}
                    <br />
                    Longitude: {busLocation.lng.toFixed(4)}
                  </div>
                </div>
              </Popup>
            </Marker>
          )}
        </MapContainer>

        {/* Floating Telemetry & ETA Dashboard */}
        <div className="absolute top-4 left-4 z-[1000] w-80 max-w-[calc(100vw-32px)]">
          <Card className="shadow-xl border-2 border-border/80 bg-background/95 backdrop-blur-md rounded-2xl overflow-hidden">
            <CardHeader className="p-4 pb-3 border-b bg-muted/20 flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Navigation className="w-4 h-4 text-primary shrink-0" /> Live
                Journey Status
              </CardTitle>
              <div className="flex items-center gap-1.5 shrink-0">
                {isOnBreak && (
                  <Badge
                    variant="outline"
                    className="font-bold text-[10px] bg-amber-500/10 text-amber-600 border-amber-500/30 flex items-center gap-1"
                  >
                    <Coffee className="w-2.5 h-2.5" /> ON BREAK
                  </Badge>
                )}
                {delayInfo && delayInfo.delayMinutes > 0 && (
                  <Badge
                    variant="destructive"
                    className="font-bold text-[10px] tabular-nums"
                  >
                    +{delayInfo.delayMinutes}m DELAY
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className="font-bold text-[10px] uppercase"
                >
                  {trip.status || "SCHEDULED"}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="p-4 space-y-3.5">
              {nextStop ? (
                <div className="bg-primary/5 border border-primary/20 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-primary uppercase tracking-wider">
                      Next Upcoming Stop
                    </span>
                    <span className="text-xs font-extrabold text-foreground flex items-center gap-1 tabular-nums shrink-0">
                      <Clock className="w-3 h-3 text-muted-foreground" /> ~
                      {estimatedMinutes + (delayInfo?.delayMinutes || 0)} mins
                    </span>
                  </div>
                  <div className="font-bold text-sm text-foreground truncate">
                    {nextStop.stop?.name || "Next Station"}
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                    <span>
                      Approx. {distanceToNextStop.toFixed(1)} km away{" "}
                      {isOnBreak ? "(Paused)" : ""}
                    </span>
                    <span className="font-semibold text-foreground flex items-center gap-1">
                      <Gauge className="w-3 h-3 text-primary" />
                      {Math.round(busSpeed)} km/h
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-muted/40 rounded-xl p-3 text-xs text-muted-foreground">
                  Bus GPS is awaiting movement updates along the route.
                </div>
              )}

              {/* Route Completion Progress */}
              {totalDistance > 0 && (
                <div className="space-y-1 bg-muted/20 p-2.5 rounded-xl border">
                  <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <span>Route Completed</span>
                    <span className="font-mono text-primary font-bold tabular-nums">
                      {progressPercent}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${Math.max(4, progressPercent)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Waypoints Progress */}
              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between items-center text-xs font-semibold text-muted-foreground tabular-nums">
                  <span>Route Stops ({sortedStops.length})</span>
                  <span>{trip.bus?.capacity || 40} Seats Total</span>
                </div>
                <div className="max-h-36 overflow-y-auto pr-1 space-y-1 text-xs">
                  {sortedStops.map((s: any, i: number) => {
                    const isNext =
                      nextStop &&
                      (s.stopId
                        ? s.stopId === nextStop.stopId
                        : s.order === nextStop.order)
                    const isPassed =
                      nextStopIndex > 0 &&
                      i <
                        sortedStops.findIndex((item: any) =>
                          nextStop?.stopId
                            ? item.stopId === nextStop.stopId
                            : item.order === nextStop?.order
                        )

                    return (
                      <div
                        key={s.stopId || i}
                        className={`flex items-center justify-between gap-2 py-1 px-2 rounded-lg ${
                          isNext
                            ? "bg-primary/10 text-primary font-semibold"
                            : isPassed
                            ? "text-muted-foreground opacity-70"
                            : "hover:bg-muted/30"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded-full flex items-center justify-center font-bold text-[9px] shrink-0 ${
                              isNext
                                ? "bg-primary text-primary-foreground"
                                : isPassed
                                ? "bg-emerald-500/20 text-emerald-600"
                                : "bg-muted"
                            }`}
                          >
                            {isPassed ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              s.order || i + 1
                            )}
                          </span>
                          <span className="font-medium truncate">
                            {s.stop?.name}
                          </span>
                        </div>
                        {isNext && (
                          <span className="text-[9px] font-bold uppercase tracking-wider shrink-0">
                            Next
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
