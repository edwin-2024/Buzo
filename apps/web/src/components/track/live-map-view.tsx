import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  ZoomControl,
  useMap,
  useMapEvents,
} from "react-leaflet"
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import { io, type Socket } from "socket.io-client"
import { toast } from "sonner"
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Coffee,
  Gauge,
  LocateFixed,
  Navigation,
  Radio,
  RotateCcw,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useTheme } from "@/hooks/use-theme"
import { api } from "@/lib/axios"
import { MAP_ATTRIBUTION, MAP_TILE_URLS, getSocketUrl } from "@/lib/env"
import { calculateDistance, resolveForwardNextStop } from "@/lib/geo"
import { prefersReducedMotion } from "@/lib/motion"
import {
  getOrderedStops,
  type BreakInfo,
  type DelayInfo,
  type RouteStop,
  type Trip,
} from "@/lib/routes"
import { cn } from "@/lib/utils"

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function parseCoord(value: number | string | null | undefined): number | null {
  if (value == null || (typeof value === "string" && value.trim() === "")) {
    return null
  }
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function parseTimestampMs(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

interface CoachPopupData {
  busNumber: string
  isOnBreak: boolean
  speed: number
  lat: number
  lng: number
}

function buildCoachPopupHtml(data: CoachPopupData): string {
  const safeBus = escapeHtml(data.busNumber)
  return `
    <div style="padding:2px;font-family:var(--font-sans);min-width:150px;">
      <div style="font-size:12px;font-weight:600;color:hsl(var(--primary-ink));">Live telemetry</div>
      <div style="font-size:15px;font-weight:700;margin-top:2px;font-family:var(--font-mono);">
        ${safeBus}${data.isOnBreak ? " (Paused)" : ""}
      </div>
      <div style="font-size:12px;color:hsl(var(--muted-foreground));margin-top:4px;font-family:var(--font-mono);font-variant-numeric:tabular-nums;">
        Speed: ${Math.round(data.speed)} km/h<br/>
        Lat: ${data.lat.toFixed(4)}<br/>
        Lng: ${data.lng.toFixed(4)}
      </div>
    </div>
  `
}

const COBALT_PRIMARY = "#1456DB"
const COBALT_OUTER = "#2563EB"
const AMBER_BREAK = "#d97706"

function createCoachDivIcon(
  busNumber: string,
  isLive: boolean,
  isOnBreak: boolean,
  heading: number | null
): L.DivIcon {
  const bgColor = isOnBreak ? AMBER_BREAK : COBALT_PRIMARY
  const ringColor = isOnBreak ? "#f59e0b" : COBALT_OUTER
  const safeBusNumber = escapeHtml(busNumber)
  const rotation = typeof heading === "number" && Number.isFinite(heading) ? heading : 0

  return L.divIcon({
    className: "buzo-coach-marker",
    html: `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
        <div style="
          position:absolute;
          top:-26px;
          background:${isOnBreak ? "#78350f" : "#0f172a"};
          color:#fff;
          font-family:var(--font-mono);
          font-size:11px;
          font-weight:600;
          padding:2px 7px;
          border-radius:6px;
          white-space:nowrap;
          box-shadow:0 2px 8px rgba(0,0,0,0.3);
          border:1px solid rgba(255,255,255,0.2);
        ">
          ${safeBusNumber}${isOnBreak ? " · Paused" : ""}
        </div>
        ${
          isLive && !isOnBreak
            ? `<div class="buzo-pulse-ring" style="position:absolute;width:46px;height:46px;border-radius:50%;border:2px solid ${ringColor};top:-4px;"></div>`
            : ""
        }
        <div class="buzo-coach-rotator" style="
          width:38px;
          height:38px;
          background:${bgColor};
          border-radius:50%;
          display:flex;
          align-items:center;
          justify-content:center;
          border:3px solid #ffffff;
          box-shadow:0 4px 14px ${
            isOnBreak ? "rgba(217,119,6,0.45)" : "rgba(20,86,219,0.45)"
          };
          transform:rotate(${rotation}deg);
        ">
          ${
            isOnBreak
              ? `<svg style="width:16px;height:16px;color:#fff;" fill="currentColor" viewBox="0 0 24 24"><path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/></svg>`
              : `<svg style="width:18px;height:18px;color:#fff;" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>`
          }
        </div>
      </div>
    `,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  })
}

function createStopDivIcon(
  order: number,
  isFirst: boolean,
  isLast: boolean
): L.DivIcon {
  const bg = isFirst ? "#059669" : isLast ? "#dc2626" : COBALT_PRIMARY
  return L.divIcon({
    className: "buzo-stop-marker",
    html: `
      <div style="
        width:24px;
        height:24px;
        background:${bg};
        color:#ffffff;
        border-radius:50%;
        display:flex;
        align-items:center;
        justify-content:center;
        font-family:var(--font-mono);
        font-size:11px;
        font-weight:700;
        border:2px solid #ffffff;
        box-shadow:0 2px 6px rgba(0,0,0,0.28);
      ">
        ${order}
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

/**
 * Persistent single-node Leaflet coach marker that glides coordinates and
 * rotates `.buzo-coach-rotator` directly on the DOM node without rebuilding the icon.
 */
function CoachMarker({
  position,
  heading,
  busNumber,
  isLive,
  isOnBreak,
  speed,
}: {
  position: { lat: number; lng: number }
  heading: number | null
  busNumber: string
  isLive: boolean
  isOnBreak: boolean
  speed: number
}) {
  const map = useMap()
  const markerRef = useRef<L.Marker | null>(null)
  const headingRef = useRef<number | null>(heading)
  const popupDataRef = useRef<CoachPopupData>({
    busNumber,
    isOnBreak,
    speed,
    lat: position.lat,
    lng: position.lng,
  })

  useEffect(() => {
    headingRef.current = heading
  }, [heading])

  // Create persistent marker once on mount & clean up on unmount
  useEffect(() => {
    const marker = L.marker([position.lat, position.lng], {
      icon: createCoachDivIcon(busNumber, isLive, isOnBreak, headingRef.current),
      zIndexOffset: 1000,
    }).addTo(map)
    marker.bindPopup(buildCoachPopupHtml(popupDataRef.current))
    const handlePopupOpen = () => {
      marker.setPopupContent(buildCoachPopupHtml(popupDataRef.current))
    }
    marker.on("popupopen", handlePopupOpen)
    markerRef.current = marker

    return () => {
      marker.off("popupopen", handlePopupOpen)
      marker.remove()
      markerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map])

  // Swap icon HTML only when status/label actually changes
  useEffect(() => {
    markerRef.current?.setIcon(
      createCoachDivIcon(busNumber, isLive, isOnBreak, headingRef.current)
    )
  }, [busNumber, isLive, isOnBreak])

  // Update position & refresh popup content only when open (freshly populated on popupopen)
  useEffect(() => {
    const nextPopupData: CoachPopupData = {
      busNumber,
      isOnBreak,
      speed,
      lat: position.lat,
      lng: position.lng,
    }
    popupDataRef.current = nextPopupData
    const marker = markerRef.current
    if (!marker) return
    marker.setLatLng([position.lat, position.lng])

    if (marker.isPopupOpen()) {
      marker.setPopupContent(buildCoachPopupHtml(nextPopupData))
    }
  }, [position.lat, position.lng, speed, busNumber, isOnBreak])

  // Smoothly rotate existing `.buzo-coach-rotator` node on heading change
  useEffect(() => {
    const el = markerRef.current?.getElement()
    const rotator = el?.querySelector<HTMLElement>(".buzo-coach-rotator")
    if (rotator && typeof heading === "number" && Number.isFinite(heading)) {
      rotator.style.transform = `rotate(${heading}deg)`
    }
  }, [heading])

  return null
}

function MapController({
  center,
  follow,
}: {
  center: [number, number]
  follow: boolean
}) {
  const map = useMap()
  useEffect(() => {
    if (!follow) return
    const reduce = prefersReducedMotion()
    map.panTo(center, { animate: !reduce, duration: reduce ? 0 : 0.6 })
  }, [center, follow, map])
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
      const reduce = prefersReducedMotion()
      map.fitBounds(bounds, { padding: [56, 56], animate: !reduce })
      fittedTripRef.current = tripKey
    }
  }, [points, tripKey, map])

  return null
}

/**
 * Disables follow mode whenever the user drags or uses wheel/touch zoom on the map.
 */
function UserInteractionGuard({ onUserMove }: { onUserMove: () => void }) {
  const onUserMoveRef = useRef(onUserMove)
  useEffect(() => {
    onUserMoveRef.current = onUserMove
  }, [onUserMove])

  const map = useMapEvents({
    dragstart: () => {
      onUserMoveRef.current()
    },
  })

  useEffect(() => {
    const container = map.getContainer()
    const handleWheel = () => onUserMoveRef.current()
    container.addEventListener("wheel", handleWheel, { passive: true })

    // Re-sync tile bounds immediately on initial layout or viewport resize
    const rafId = window.requestAnimationFrame(() => map.invalidateSize())
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(container)

    return () => {
      window.cancelAnimationFrame(rafId)
      observer.disconnect()
      container.removeEventListener("wheel", handleWheel)
    }
  }, [map])

  return null
}

interface TelemetryContentProps {
  trip: Trip
  nextStop: RouteStop | null
  nextStopIndex: number
  distanceToNextStop: number
  estimatedMinutes: number
  busSpeed: number
  totalDistance: number
  progressPercent: number
  sortedStops: RouteStop[]
  nextStopSortedIdx: number
  delayInfo: DelayInfo | null
  isOnBreak: boolean
}

function TelemetryDetails({
  trip,
  nextStop,
  nextStopIndex,
  distanceToNextStop,
  estimatedMinutes,
  busSpeed,
  totalDistance,
  progressPercent,
  sortedStops,
  nextStopSortedIdx,
  delayInfo,
  isOnBreak,
}: TelemetryContentProps) {
  return (
    <div className="space-y-3.5">
      {nextStop ? (
        <div className="space-y-1.5 rounded-xl border border-primary/20 bg-primary/6 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-primary-ink">
              Next stop
            </span>
            <span className="flex shrink-0 items-center gap-1 font-mono text-xs font-bold tabular-nums text-foreground">
              <Clock className="h-3 w-3 text-muted-foreground" />~
              {estimatedMinutes + (delayInfo?.delayMinutes || 0)} min
            </span>
          </div>
          <div className="truncate text-sm font-bold text-foreground">
            {nextStop.stop?.name || "Next station"}
          </div>
          <div className="flex items-center justify-between font-mono text-xs tabular-nums text-muted-foreground">
            <span>
              {distanceToNextStop.toFixed(1)} km{isOnBreak ? " (paused)" : ""}
            </span>
            <span className="flex items-center gap-1 font-semibold text-foreground">
              <Gauge className="h-3 w-3 text-primary-ink" />
              {Math.round(busSpeed)} km/h
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-secondary/40 p-3 text-xs text-muted-foreground">
          Awaiting GPS updates along this route.
        </div>
      )}

      {/* Route completion bar (GPU scaleX) */}
      {totalDistance > 0 && (
        <div className="space-y-1.5 rounded-xl border border-border bg-secondary/30 p-2.5">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Route progress</span>
            <span className="font-mono font-semibold tabular-nums text-primary-ink">
              {progressPercent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full w-full origin-left rounded-full bg-primary transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
              style={{
                transform: `scaleX(${Math.max(0.04, progressPercent / 100)})`,
              }}
            />
          </div>
        </div>
      )}

      {/* Waypoints list (O(1) passed check via nextStopSortedIdx) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-medium text-muted-foreground tabular-nums">
          <span>Stops ({sortedStops.length})</span>
          <span>{trip.bus?.capacity || 40} seats</span>
        </div>
        <div className="max-h-36 space-y-1 overflow-y-auto pr-1 text-xs">
          {sortedStops.map((s, i) => {
            const isNext = nextStopSortedIdx >= 0 && i === nextStopSortedIdx
            const isPassed =
              nextStopIndex > 0 && nextStopSortedIdx >= 0 && i < nextStopSortedIdx

            return (
              <div
                key={s.stopId || i}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg px-2 py-1",
                  isNext
                    ? "bg-primary/10 font-semibold text-primary-ink"
                    : isPassed
                      ? "text-muted-foreground/80"
                      : "text-foreground"
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold",
                      isNext
                        ? "bg-primary text-primary-foreground"
                        : isPassed
                          ? "bg-emerald-500/15 text-success"
                          : "bg-secondary text-muted-foreground"
                    )}
                  >
                    {isPassed ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      s.order || i + 1
                    )}
                  </span>
                  <span className="truncate font-medium">{s.stop?.name}</span>
                </div>
                {isNext && (
                  <span className="shrink-0 text-xs font-semibold">Next</span>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function LiveMapView({ tripId }: { tripId: string }) {
  const navigate = useNavigate()
  const { theme } = useTheme()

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
  const [isSheetExpanded, setIsSheetExpanded] = useState(false)
  const latestLocationTimestampRef = useRef<number | null>(null)
  const hasSocketLocationRef = useRef(false)
  const handleUserMove = useCallback(() => setFollowBus(false), [])

  const {
    data: trip,
    isLoading,
    isError,
    refetch,
  } = useQuery<Trip>({
    queryKey: ["trip", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}`)
      return data
    },
    enabled: !!tripId,
  })

  // Reset telemetry when switching trips
  useEffect(() => {
    latestLocationTimestampRef.current = null
    hasSocketLocationRef.current = false
    setBusLocation(null)
    setBusSpeed(0)
    setBusHeading(null)
    setLastUpdated(null)
    setDelayInfo(null)
    setIsOnBreak(false)
    setBreakInfo(null)
    setFollowBus(true)
    setIsSheetExpanded(false)
  }, [tripId])

  // Initial bus location fetch with AbortController cleanup
  useEffect(() => {
    if (!trip?.busId) return
    const controller = new AbortController()

    api
      .get(`/buses/${trip.busId}/location`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return
        const lat = parseCoord(res.data?.latitude)
        const lng = parseCoord(res.data?.longitude)
        if (lat === null || lng === null) return

        const incomingTs = parseTimestampMs(res.data?.updatedAt)
        const currentTs = latestLocationTimestampRef.current
        if (
          hasSocketLocationRef.current &&
          (incomingTs === null || currentTs === null || incomingTs <= currentTs)
        ) {
          return
        }

        latestLocationTimestampRef.current = incomingTs
        setBusLocation({ lat, lng })
        setBusSpeed(typeof res.data.speed === "number" ? res.data.speed : 0)
        setBusHeading(
          typeof res.data.heading === "number" ? res.data.heading : null
        )
        setLastUpdated(incomingTs !== null ? new Date(incomingTs) : new Date())
      })
      .catch((err) => {
        if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") {
          return
        }
        console.error("Failed to fetch initial bus location:", err)
      })

    return () => {
      controller.abort()
    }
  }, [trip?.busId])

  // Real-time Socket.IO connection
  useEffect(() => {
    if (!tripId || !trip?.busId) return

    const socket: Socket = io(getSocketUrl(), {
      reconnectionAttempts: 5,
      timeout: 10000,
    })

    const joinBus = () => {
      setIsSocketConnected(true)
      socket.emit("bus:join", trip.busId)
    }

    socket.on("connect", joinBus)
    if (socket.connected) joinBus()

    socket.on("disconnect", () => {
      setIsSocketConnected(false)
    })

    socket.on(
      "bus:location",
      (data: {
        latitude?: number | string
        longitude?: number | string
        speed?: number
        heading?: number
        updatedAt?: string
      }) => {
        const lat = parseCoord(data?.latitude)
        const lng = parseCoord(data?.longitude)
        if (lat !== null && lng !== null) {
          const incomingTs = parseTimestampMs(data?.updatedAt)
          hasSocketLocationRef.current = true
          latestLocationTimestampRef.current = incomingTs
          setBusLocation({ lat, lng })
          if (typeof data.speed === "number") setBusSpeed(data.speed)
          if (typeof data.heading === "number") setBusHeading(data.heading)
          setLastUpdated(incomingTs !== null ? new Date(incomingTs) : new Date())
        }
      }
    )

    socket.on("bus:delay", (data: DelayInfo) => {
      if (data && typeof data.delayMinutes === "number") {
        setDelayInfo(data)
        if (data.delayMinutes > 0) {
          toast.warning(`Delay alert: +${data.delayMinutes} mins`, {
            description: data.reason || "Traffic delay reported on route.",
            duration: 7000,
          })
        } else {
          toast.success("Bus is back on schedule", { duration: 4500 })
        }
      }
    })

    socket.on("bus:break", (data: BreakInfo) => {
      if (data && typeof data.onBreak === "boolean") {
        setIsOnBreak(data.onBreak)
        setBreakInfo(data.onBreak ? data : null)
        if (data.onBreak) {
          toast.warning("Driver is on a rest break", {
            description: data.reason || "Coach is temporarily paused.",
            duration: 7000,
          })
        } else {
          toast.success("Trip resumed: back on route", { duration: 4500 })
        }
      }
    })

    return () => {
      socket.emit("bus:leave", trip.busId)
      socket.off("connect", joinBus)
      socket.off("disconnect")
      socket.off("bus:location")
      socket.off("bus:delay")
      socket.off("bus:break")
      socket.disconnect()
    }
  }, [tripId, trip?.busId])

  const sortedStops = useMemo(() => getOrderedStops(trip), [trip])

  const validStops = useMemo(
    () =>
      sortedStops.filter(
        (s) =>
          parseCoord(s.stop?.latitude) !== null &&
          parseCoord(s.stop?.longitude) !== null
      ),
    [sortedStops]
  )

  const routePoints = useMemo<[number, number][]>(
    () =>
      validStops.map((s) => [
        parseCoord(s.stop!.latitude)!,
        parseCoord(s.stop!.longitude)!,
      ]),
    [validStops]
  )

  const stopIcons = useMemo(
    () =>
      sortedStops.map((s, idx) =>
        createStopDivIcon(
          s.order || idx + 1,
          idx === 0,
          idx === sortedStops.length - 1
        )
      ),
    [sortedStops]
  )

  const effectiveSpeedKmh = busSpeed > 5 ? busSpeed : 35

  const { nextStop, nextStopIndex, distanceToNextStop, segmentProgress } =
    useMemo(() => {
      if (!busLocation || validStops.length === 0) {
        return {
          nextStop: null,
          nextStopIndex: -1,
          distanceToNextStop: 0,
          segmentProgress: 0,
        }
      }
      return resolveForwardNextStop(
        busLocation,
        busHeading,
        busSpeed,
        validStops
      )
    }, [busLocation, busHeading, busSpeed, validStops])

  // Single O(N) lookup instead of O(N²) findIndex inside .map
  const nextStopSortedIdx = useMemo(() => {
    if (!nextStop) return -1
    return sortedStops.findIndex((item) =>
      nextStop.stopId
        ? item.stopId === nextStop.stopId
        : item.order === nextStop.order
    )
  }, [sortedStops, nextStop])

  if (isLoading) {
    return (
      <div className="container mx-auto space-y-4 px-4 py-8 sm:px-6">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-[560px] w-full rounded-2xl" />
      </div>
    )
  }

  if (isError || !trip) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-16 text-center">
        <AlertCircle className="mx-auto h-11 w-11 text-destructive-ink" />
        <h2 className="text-2xl font-bold">
          {isError ? "Unable to load trip telemetry" : "Trip not found"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {isError
            ? "Could not connect to the telemetry service."
            : "This trip may have been removed or is no longer available."}
        </p>
        <div className="flex justify-center gap-3">
          {isError && (
            <Button onClick={() => void refetch()} className="gap-2 rounded-xl">
              <RotateCcw className="h-4 w-4" />
              Retry
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => navigate("/track")}
            className="rounded-xl"
          >
            Back to fleet radar
          </Button>
        </div>
      </div>
    )
  }

  const center: [number, number] =
    busLocation && followBus
      ? [busLocation.lat, busLocation.lng]
      : routePoints.length > 0
        ? routePoints[0]
        : [12.9716, 77.5946]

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

  const telemetryProps: TelemetryContentProps = {
    trip,
    nextStop,
    nextStopIndex,
    distanceToNextStop,
    estimatedMinutes,
    busSpeed,
    totalDistance,
    progressPercent,
    sortedStops,
    nextStopSortedIdx,
    delayInfo,
    isOnBreak,
  }

  return (
    <div className="flex h-[calc(100dvh-60px)] flex-col overflow-hidden">
      {/* Control Bar */}
      <div className="z-20 border-b border-border bg-background/95 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="container mx-auto flex flex-col justify-between gap-2.5 md:flex-row md:items-center">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={() => navigate("/track")}
              title="Back to fleet radar"
              aria-label="Back to fleet radar"
              className="h-9 w-9 shrink-0 rounded-xl"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className="shrink-0 border-primary/25 bg-primary/10 font-mono text-xs font-semibold text-primary-ink"
                >
                  {trip.bus?.number || "Coach"}
                </Badge>
                <h1 className="truncate text-base font-bold tracking-tight text-foreground sm:text-lg">
                  {trip.route?.name || "Live route"}
                </h1>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Radio
                    className={cn(
                      "h-3.5 w-3.5",
                      isSocketConnected ? "text-success" : "text-warning"
                    )}
                  />
                  {isSocketConnected ? "Live telemetry" : "Connecting..."}
                </span>
                {busLocation && (
                  <>
                    <span>·</span>
                    <span className="flex items-center gap-1 font-mono font-semibold tabular-nums text-foreground">
                      <Gauge className="h-3 w-3 text-primary-ink" />
                      {Math.round(busSpeed)} km/h
                    </span>
                  </>
                )}
                {isOnBreak ? (
                  <>
                    <span>·</span>
                    <span className="flex items-center gap-1 font-semibold text-warning">
                      <Coffee className="h-3 w-3" />
                      On break
                    </span>
                  </>
                ) : lastUpdated ? (
                  <>
                    <span>·</span>
                    <span className="font-mono tabular-nums text-success">
                      {lastUpdated.toLocaleTimeString()}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-end md:self-auto">
            <Button
              variant={followBus ? "default" : "outline"}
              size="sm"
              onClick={() => setFollowBus((prev) => !prev)}
              className="gap-1.5 rounded-xl text-xs font-semibold"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {followBus ? "Following" : "Free pan"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/booking/${tripId}`)}
              className="rounded-xl text-xs font-semibold"
            >
              Seat map
            </Button>
          </div>
        </div>
      </div>

      {/* Break / Delay Banners */}
      {isOnBreak && (
        <div className="z-10 flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/12 px-4 py-2 text-xs font-medium text-warning sm:px-6">
          <span className="flex items-center gap-2">
            <Coffee className="h-4 w-4 shrink-0" />
            <span>
              <strong>Driver on break:</strong>{" "}
              {breakInfo?.reason || "Coach is temporarily paused."}
            </span>
          </span>
          {breakInfo?.timestamp && (
            <span className="shrink-0 font-mono tabular-nums">
              {new Date(breakInfo.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
      )}

      {delayInfo && delayInfo.delayMinutes > 0 && (
        <div className="z-10 flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-medium text-warning sm:px-6">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong>Delayed +{delayInfo.delayMinutes}m:</strong>{" "}
              {delayInfo.reason || "Traffic delay reported on route."}
            </span>
          </span>
          <span className="shrink-0 font-mono tabular-nums">
            {new Date(delayInfo.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      )}

      {/* Isolated Map Viewport (header dropdowns & chatbot always stay above) */}
      <div className="relative isolate z-0 w-full flex-1">
        <MapContainer
          center={center}
          zoom={13}
          scrollWheelZoom={true}
          zoomControl={false}
          className="h-full w-full"
        >
          <TileLayer
            attribution={MAP_ATTRIBUTION}
            url={MAP_TILE_URLS[theme]}
          />

          <ZoomControl position="topright" />

          <MapFitBounds points={routePoints} tripKey={tripId} />
          <MapController center={center} follow={Boolean(followBus && busLocation)} />
          <UserInteractionGuard onUserMove={handleUserMove} />

          {routePoints.length > 1 && (
            <>
              <Polyline
                positions={routePoints}
                color={COBALT_PRIMARY}
                weight={8}
                opacity={0.22}
              />
              <Polyline
                positions={routePoints}
                color={COBALT_OUTER}
                weight={4.5}
                opacity={0.92}
              />
            </>
          )}

          {sortedStops.map((s, idx) => {
            const stop = s.stop
            if (!stop) return null
            const lat = parseCoord(stop.latitude)
            const lng = parseCoord(stop.longitude)
            if (lat === null || lng === null) return null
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
                icon={stopIcons[idx]}
              >
                <Popup>
                  <div className="min-w-[160px] p-0.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {isFirst
                          ? "Origin"
                          : isLast
                            ? "Destination"
                            : `Stop ${s.order || idx + 1}`}
                      </span>
                      {s.distanceFromStart !== undefined && (
                        <span className="font-mono tabular-nums">
                          {s.distanceFromStart} km
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-popover-foreground">
                      {stop.name}
                    </div>
                    {etaFromBus !== null && (
                      <div className="mt-1.5 flex items-center gap-1 border-t border-border pt-1.5 font-mono text-xs font-semibold tabular-nums text-primary-ink">
                        <Clock className="h-3 w-3" />~{etaFromBus} min (
                        {distFromBus?.toFixed(1)} km)
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            )
          })}

          {busLocation && (
            <CoachMarker
              position={busLocation}
              heading={busHeading}
              busNumber={trip.bus?.number || "Coach"}
              isLive={isSocketConnected}
              isOnBreak={isOnBreak}
              speed={busSpeed}
            />
          )}
        </MapContainer>

        {/* Desktop Floating Telemetry Card (md+) */}
        <div className="pointer-events-auto absolute left-4 top-4 z-[450] hidden w-80 md:block">
          <Card className="card-luxe overflow-hidden rounded-2xl bg-card/95 backdrop-blur-md shadow-xl">
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-sm font-bold">
                <Navigation className="h-4 w-4 shrink-0 text-primary-ink" />
                Live status
              </CardTitle>
              <div className="flex shrink-0 items-center gap-1.5">
                {isOnBreak && (
                  <Badge
                    variant="outline"
                    className="border-amber-500/35 bg-amber-500/12 text-xs text-warning"
                  >
                    Paused
                  </Badge>
                )}
                {delayInfo && delayInfo.delayMinutes > 0 && (
                  <Badge variant="destructive" className="font-mono text-xs tabular-nums">
                    +{delayInfo.delayMinutes}m
                  </Badge>
                )}
                <Badge variant="outline" className="text-xs">
                  {trip.status.replace("_", " ")}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              <TelemetryDetails {...telemetryProps} />
            </CardContent>
          </Card>
        </div>

        {/* Mobile Collapsible Bottom Sheet (< md) — never blocks map & zoom controls */}
        <div className="safe-pb pointer-events-auto absolute inset-x-3 bottom-2 z-[450] md:hidden">
          <div className="card-luxe overflow-hidden rounded-2xl bg-card/95 shadow-xl backdrop-blur-md">
            <button
              type="button"
              aria-expanded={isSheetExpanded}
              onClick={() => setIsSheetExpanded((prev) => !prev)}
              className="btn-tactile flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Navigation className="h-3.5 w-3.5 shrink-0 text-primary-ink" />
                  <span className="truncate font-semibold text-foreground">
                    {nextStop?.stop?.name || trip.route?.name || "Live status"}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                  {nextStop ? (
                    <>
                      <span className="font-semibold text-primary-ink">
                        ~{estimatedMinutes + (delayInfo?.delayMinutes || 0)} min
                      </span>
                      <span>·</span>
                      <span>{distanceToNextStop.toFixed(1)} km</span>
                      <span>·</span>
                    </>
                  ) : null}
                  <span>{Math.round(busSpeed)} km/h</span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {totalDistance > 0 && (
                  <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                    {progressPercent}%
                  </span>
                )}
                {isSheetExpanded ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            </button>

            <div
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                isSheetExpanded
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0"
              )}
            >
              <div className="overflow-hidden">
                <div className="max-h-[45dvh] overflow-y-auto border-t border-border p-4">
                  <TelemetryDetails {...telemetryProps} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
