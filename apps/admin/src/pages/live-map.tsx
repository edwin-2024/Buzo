import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet"
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import {
  MapIcon,
  Bus as BusIcon,
  Coffee,
  AlertTriangle,
  Clock,
  Gauge,
  Navigation,
  Radio,
  Search,
  Maximize2,
  X,
  Compass,
  Users,
  Loader2,
} from "lucide-react"

import { api } from "@/lib/axios"
import { busesApi } from "@/api/buses"
import { MAP_ATTRIBUTION, MAP_TILE_URLS } from "@/lib/env"
import { prefersReducedMotion } from "@/lib/motion"
import { useTheme } from "@/hooks/use-theme"
import { useFleetStore, type LiveBusLocation } from "@/stores/fleet.store"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { QueryErrorState } from "@/components/ui/query-error-state"
import { cn } from "@/lib/utils"

interface BusRecord {
  id: string
  number: string
  capacity: number
  driver?: {
    id?: string
    user?: { name?: string; email?: string }
  } | null
}

interface ApiBusLocation {
  busId: string
  latitude: number | string
  longitude: number | string
  speed?: number | string | null
  heading?: number | string | null
  lastUpdated?: string | null
  updatedAt?: string | null
  bus?: { number?: string }
}

type VehicleStatus = "live" | "break" | "delayed"

const iconCache = new Map<string, L.DivIcon>()

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function getBusDivIcon(
  busNumber: string,
  status: VehicleStatus,
  heading: number
): L.DivIcon {
  const roundedHeading = ((Math.round(heading / 5) * 5) % 360 + 360) % 360
  const cacheKey = `${busNumber}|${status}|${roundedHeading}`
  const cached = iconCache.get(cacheKey)
  if (cached) return cached

  const bg =
    status === "break"
      ? "#d97706"
      : status === "delayed"
        ? "#dc2626"
        : "#2563eb"
  const safeBusLabel = escapeHtml(busNumber)

  const icon = L.divIcon({
    className: "admin-bus-marker",
    html: `
      <div style="position: relative; width: 42px; height: 42px; display: flex; align-items: center; justify-content: center;">
        <div title="Bus ${safeBusLabel}" style="
          width: 36px;
          height: 36px;
          background: ${bg};
          border: 2.5px solid #ffffff;
          border-radius: 50%;
          box-shadow: 0 4px 12px rgba(0,0,0,0.35);
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          transform: rotate(${roundedHeading}deg);
        ">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 6v6"></path>
            <path d="M15 6v6"></path>
            <path d="M2 12h19.6"></path>
            <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.6-.5-1-1.1-1H3.1c-.6 0-1.1.4-1.1 1 0 .4.1.8.2 1.2l.8 2.8h3"></path>
            <path d="M4 6V5c0-1.1.9-2 2-2h12a2 2 0 0 1 2 2v1"></path>
            <circle cx="7" cy="18" r="2"></circle>
            <circle cx="17" cy="18" r="2"></circle>
          </svg>
        </div>
        ${
          status !== "break"
            ? `<div class="buzo-pulse-ring" style="
                position: absolute;
                width: 44px;
                height: 44px;
                border-radius: 50%;
                border: 2px solid ${bg};
                top: -1px;
                left: -1px;
                pointer-events: none;
              "></div>`
            : ""
        }
      </div>
    `,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -21],
  })

  if (iconCache.size > 300) {
    iconCache.clear()
  }
  iconCache.set(cacheKey, icon)
  return icon
}

// Fits camera only on initial load (once) or explicit user action — never hijacks panning on socket ticks.
function MapController({
  center,
  fitPointsRef,
  hasPoints,
  fitTrigger,
}: {
  center: [number, number] | null
  fitPointsRef: React.RefObject<[number, number][]>
  hasPoints: boolean
  fitTrigger: number
}) {
  const map = useMap()
  const hasAutoFittedRef = useRef(false)

  useEffect(() => {
    const container = map.getContainer()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false })
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [map])

  useEffect(() => {
    if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) {
      return
    }
    const reduced = prefersReducedMotion()
    map.flyTo(center, Math.max(map.getZoom(), 13), {
      animate: !reduced,
      duration: reduced ? 0 : 0.7,
    })
  }, [center, map])

  useEffect(() => {
    const runFit = () => {
      const points = fitPointsRef.current
      if (!points || points.length === 0) return
      const reduced = prefersReducedMotion()
      if (points.length === 1) {
        map.flyTo(points[0], 13, {
          animate: !reduced,
          duration: reduced ? 0 : 0.6,
        })
        return
      }
      const bounds = L.latLngBounds(points)
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          padding: [48, 48],
          maxZoom: 14,
          animate: !reduced,
        })
      }
    }

    if (fitTrigger > 0) {
      runFit()
      return
    }

    if (hasPoints && !hasAutoFittedRef.current) {
      hasAutoFittedRef.current = true
      runFit()
    }
  }, [fitTrigger, hasPoints, fitPointsRef, map])

  return null
}

function normalizeSnapshot(loc: ApiBusLocation): LiveBusLocation | null {
  if (!loc?.busId) return null
  const latitude = Number(loc.latitude)
  const longitude = Number(loc.longitude)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    busId: loc.busId,
    latitude,
    longitude,
    speed: Number.isFinite(Number(loc.speed)) ? Number(loc.speed) : 0,
    heading: Number.isFinite(Number(loc.heading)) ? Number(loc.heading) : 0,
    lastUpdated: loc.lastUpdated || loc.updatedAt || new Date().toISOString(),
    bus: loc.bus,
  }
}

export function LiveMapPage() {
  const { theme } = useTheme()

  const isConnected = useFleetStore((state) => state.isConnected)
  const liveLocations = useFleetStore((state) => state.liveLocations)
  const delayAlerts = useFleetStore((state) => state.delayAlerts)
  const breakAlerts = useFleetStore((state) => state.breakAlerts)
  const seedLocations = useFleetStore((state) => state.seedLocations)

  const [selectedCoords, setSelectedCoords] = useState<[number, number] | null>(
    null
  )
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null)
  const [rosterSearch, setRosterSearch] = useState("")
  const [fitTrigger, setFitTrigger] = useState(0)

  const {
    data: buses,
    isLoading: busesLoading,
    isError: busesError,
    isFetching: busesFetching,
    refetch: refetchBuses,
  } = useQuery<BusRecord[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  })

  const {
    data: initialLocations,
    isLoading: locationsLoading,
    isError: locationsError,
    isFetching: locationsFetching,
    refetch: refetchLocations,
  } = useQuery<ApiBusLocation[]>({
    queryKey: ["bus-locations"],
    queryFn: async () => {
      const { data } = await api.get("/buses/locations")
      return data
    },
    staleTime: 10_000,
  })

  useEffect(() => {
    if (!initialLocations) return
    const normalized = initialLocations
      .map(normalizeSnapshot)
      .filter((loc): loc is LiveBusLocation => loc !== null)
    if (normalized.length > 0) {
      seedLocations(normalized)
    }
  }, [initialLocations, seedLocations])

  const busesById = useMemo(() => {
    const map = new Map<string, BusRecord>()
    for (const bus of buses ?? []) {
      map.set(bus.id, bus)
    }
    return map
  }, [buses])

  const locationArray = useMemo(
    () => Object.values(liveLocations),
    [liveLocations]
  )

  const validPoints = useMemo<[number, number][]>(() => {
    const points: [number, number][] = []
    for (const loc of locationArray) {
      if (Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
        points.push([loc.latitude, loc.longitude])
      }
    }
    return points
  }, [locationArray])

  const fitPointsRef = useRef<[number, number][]>(validPoints)
  // Sync before paint so child MapController passive effects read fresh points.
  useLayoutEffect(() => {
    fitPointsRef.current = validPoints
  }, [validPoints])

  const defaultCenter: [number, number] =
    validPoints.length > 0 ? validPoints[0] : [12.9716, 77.5946]

  const activeBusesCount = validPoints.length
  const movingBusesCount = useMemo(
    () =>
      locationArray.filter(
        (loc) => loc.speed > 0 && !breakAlerts[loc.busId]?.onBreak
      ).length,
    [locationArray, breakAlerts]
  )
  const onBreakCount = Object.keys(breakAlerts).length
  const delayedCount = Object.keys(delayAlerts).length

  const filteredRosterBuses = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase()
    if (!q) return buses ?? []
    return (buses ?? []).filter(
      (bus) =>
        bus.number?.toLowerCase().includes(q) ||
        bus.driver?.user?.name?.toLowerCase().includes(q)
    )
  }, [buses, rosterSearch])

  const selectedBus = selectedBusId ? busesById.get(selectedBusId) ?? null : null

  const handleFocusBus = (busId: string, lat?: number, lng?: number) => {
    setSelectedBusId(busId)
    if (
      lat !== undefined &&
      lng !== undefined &&
      Number.isFinite(lat) &&
      Number.isFinite(lng)
    ) {
      setSelectedCoords([lat, lng])
    }
  }

  const handleClearFocus = () => {
    setSelectedBusId(null)
    setSelectedCoords(null)
  }

  const handleFitAllVehicles = () => {
    handleClearFocus()
    setFitTrigger((prev) => prev + 1)
  }

  const isLoadingInitial =
    (busesLoading || locationsLoading) && locationArray.length === 0
  const hasFatalError =
    (busesError || locationsError) && locationArray.length === 0

  return (
    <div className="h-full w-full flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_350px] overflow-hidden">
      {/* Map Stage */}
      <div className="relative flex-1 min-h-[360px] lg:min-h-0 flex flex-col isolate z-0 border-b lg:border-b-0 lg:border-r border-border">
        {/* Compact Radar Status Bar */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 h-12 shrink-0 border-b border-border bg-card/95 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap tabular-nums min-w-0">
            <MapIcon className="h-4 w-4 text-primary-ink shrink-0" aria-hidden="true" />
            <Badge
              variant="outline"
              className="bg-primary/10 text-primary-ink border-primary/25 text-xs whitespace-nowrap"
            >
              <Radio className="w-3 h-3 mr-1" aria-hidden="true" />
              {activeBusesCount} Active
            </Badge>
            <Badge
              variant="outline"
              className="bg-success/12 text-success border-success/25 text-xs whitespace-nowrap"
            >
              <Navigation className="w-3 h-3 mr-1" aria-hidden="true" />
              {movingBusesCount} Moving
            </Badge>
            {onBreakCount > 0 && (
              <Badge
                variant="outline"
                className="bg-warning/12 text-warning border-warning/25 text-xs whitespace-nowrap"
              >
                <Coffee className="w-3 h-3 mr-1" aria-hidden="true" />
                {onBreakCount} Break
              </Badge>
            )}
            {delayedCount > 0 && (
              <Badge
                variant="outline"
                className="bg-destructive/12 text-destructive-ink border-destructive/25 text-xs whitespace-nowrap"
              >
                <AlertTriangle className="w-3 h-3 mr-1" aria-hidden="true" />
                {delayedCount} Delayed
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(selectedBusId || selectedCoords) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearFocus}
                className="h-8 px-2.5 text-xs btn-tactile"
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Clear{selectedBus ? ` (${selectedBus.number})` : ""}
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={validPoints.length === 0}
              onClick={handleFitAllVehicles}
              className="h-8 px-2.5 text-xs btn-tactile"
            >
              <Maximize2 className="w-3.5 h-3.5 mr-1" />
              Fit All
            </Button>

            <Badge
              variant="outline"
              className={cn(
                "text-xs font-mono px-2 py-0.5 whitespace-nowrap hidden sm:inline-flex items-center",
                isConnected
                  ? "bg-success/12 text-success border-success/25"
                  : "bg-destructive/12 text-destructive-ink border-destructive/25"
              )}
            >
              <span
                className={cn(
                  "w-1.5 h-1.5 rounded-full mr-1.5",
                  isConnected ? "bg-success" : "bg-destructive"
                )}
              />
              {isConnected ? "CONNECTED" : "STANDBY"}
            </Badge>
          </div>
        </div>

        {/* Non-blocking warning banner if HTTP snapshot failed while socket/cache works */}
        {(busesError || locationsError) && !hasFatalError && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 px-4 py-2 bg-warning/12 border-b border-warning/25 text-xs text-warning font-medium"
          >
            <span>Snapshot refresh failed; displaying latest cached telemetry.</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-warning hover:bg-warning/15"
              onClick={() => {
                void refetchBuses()
                void refetchLocations()
              }}
            >
              Retry
            </Button>
          </div>
        )}

        <div className="flex-1 relative isolate z-0">
          {hasFatalError ? (
            <div className="h-full flex items-center justify-center p-6 bg-background">
              <QueryErrorState
                title="Unable to load live radar data"
                description="Could not retrieve fleet coaches or initial GPS positions."
                isRetrying={busesFetching || locationsFetching}
                onRetry={() => {
                  void refetchBuses()
                  void refetchLocations()
                }}
              />
            </div>
          ) : (
            <>
              {isLoadingInitial && (
                <div
                  role="status"
                  aria-label="Loading map telemetry"
                  className="absolute inset-0 z-[500] flex items-center justify-center bg-background/70 backdrop-blur-[1px]"
                >
                  <div className="card-linear rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary-ink" />
                    Syncing fleet GPS coordinates...
                  </div>
                </div>
              )}

              <MapContainer
                center={defaultCenter}
                zoom={12}
                scrollWheelZoom={true}
                style={{ height: "100%", width: "100%" }}
                className="z-0"
              >
                <MapController
                  center={selectedCoords}
                  fitPointsRef={fitPointsRef}
                  hasPoints={validPoints.length > 0}
                  fitTrigger={fitTrigger}
                />

                <TileLayer
                  attribution={MAP_ATTRIBUTION}
                  url={MAP_TILE_URLS[theme]}
                />

                {locationArray.map((loc) => {
                  if (
                    !Number.isFinite(loc.latitude) ||
                    !Number.isFinite(loc.longitude)
                  ) {
                    return null
                  }

                  const busInfo = busesById.get(loc.busId)
                  const busNumber =
                    busInfo?.number || loc.bus?.number || loc.busId.slice(-4)
                  const driverName = busInfo?.driver?.user?.name
                  const capacity = busInfo?.capacity
                  const isOnBreak = Boolean(breakAlerts[loc.busId]?.onBreak)
                  const delayAlert = delayAlerts[loc.busId]
                  const delayMinutes = delayAlert?.delayMinutes ?? 0
                  const status: VehicleStatus = isOnBreak
                    ? "break"
                    : delayMinutes > 0
                      ? "delayed"
                      : "live"
                  const speed = Math.round(loc.speed)
                  const heading = Math.round(loc.heading)

                  return (
                    <Marker
                      key={loc.busId}
                      position={[loc.latitude, loc.longitude]}
                      icon={getBusDivIcon(busNumber, status, heading)}
                    >
                      <Popup>
                        <div className="p-0.5 space-y-2 min-w-[208px] tabular-nums text-popover-foreground">
                          <div className="flex items-center justify-between border-b border-border pb-1.5 gap-2">
                            <strong className="text-sm font-bold text-foreground font-mono">
                              {busNumber}
                            </strong>
                            {capacity !== undefined && (
                              <span className="text-xs font-mono text-muted-foreground">
                                {capacity} seats
                              </span>
                            )}
                          </div>

                          <div className="space-y-1 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground flex items-center gap-1">
                                <Users className="w-3.5 h-3.5 text-primary-ink" />{" "}
                                Driver:
                              </span>
                              <span className="font-semibold text-foreground truncate max-w-[120px]">
                                {driverName || "Unassigned"}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground flex items-center gap-1">
                                <Gauge className="w-3.5 h-3.5 text-primary-ink" />{" "}
                                Speed:
                              </span>
                              <span className="font-semibold text-foreground">
                                {isOnBreak
                                  ? "0 km/h (Break)"
                                  : `${speed} km/h`}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground flex items-center gap-1">
                                <Compass className="w-3.5 h-3.5 text-primary-ink" />{" "}
                                Heading:
                              </span>
                              <span className="font-mono font-medium text-foreground">
                                {heading}°
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground">GPS:</span>
                              <span className="font-mono text-xs text-foreground">
                                {loc.latitude.toFixed(4)},{" "}
                                {loc.longitude.toFixed(4)}
                              </span>
                            </div>

                            {delayMinutes > 0 && (
                              <div className="flex items-center justify-between text-destructive-ink font-semibold">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5" /> Delay:
                                </span>
                                <span>+{delayMinutes}m</span>
                              </div>
                            )}

                            {isOnBreak && (
                              <div className="flex items-center justify-between text-warning font-semibold">
                                <span className="flex items-center gap-1">
                                  <Coffee className="w-3.5 h-3.5" /> Status:
                                </span>
                                <span>Rest Break</span>
                              </div>
                            )}
                          </div>

                          <div className="pt-1.5 border-t border-border text-xs text-muted-foreground font-mono">
                            Ping:{" "}
                            {new Date(loc.lastUpdated).toLocaleTimeString()}
                          </div>
                        </div>
                      </Popup>
                    </Marker>
                  )
                })}
              </MapContainer>
            </>
          )}
        </div>
      </div>

      {/* Fleet Roster Sidebar */}
      <aside
        aria-label="Fleet vehicle roster"
        className="h-[260px] lg:h-full flex flex-col bg-card overflow-hidden shrink-0"
      >
        <div className="p-3 border-b border-border bg-secondary/25 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-2 tabular-nums">
              <BusIcon className="w-3.5 h-3.5 text-primary-ink" />
              Roster ({filteredRosterBuses.length}
              {rosterSearch ? `/${buses?.length ?? 0}` : ""})
            </h2>
            {selectedBusId && (
              <button
                type="button"
                onClick={handleClearFocus}
                className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={rosterSearch}
              onChange={(e) => setRosterSearch(e.target.value)}
              placeholder="Search coach or driver..."
              className="pl-8 h-8 text-xs bg-background"
            />
          </div>
        </div>

        <div className="p-2.5 flex-1 overflow-y-auto space-y-2 scrollbar-thin tabular-nums">
          {busesLoading && !buses ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Loading fleet coaches...
            </div>
          ) : busesError && !buses ? (
            <QueryErrorState
              title="Roster unavailable"
              description="Failed to fetch registered vehicles."
              onRetry={() => void refetchBuses()}
              isRetrying={busesFetching}
              className="p-4"
            />
          ) : filteredRosterBuses.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              {buses?.length === 0
                ? "No fleet coaches registered."
                : "No vehicles match your search."}
            </div>
          ) : (
            filteredRosterBuses.map((bus) => {
              const loc = liveLocations[bus.id]
              const hasGps =
                loc !== undefined &&
                Number.isFinite(loc.latitude) &&
                Number.isFinite(loc.longitude)
              const isSelected = selectedBusId === bus.id
              const isOnBreak = Boolean(breakAlerts[bus.id]?.onBreak)
              const delay = delayAlerts[bus.id]?.delayMinutes ?? 0
              const driverName = bus.driver?.user?.name

              return (
                <button
                  key={bus.id}
                  type="button"
                  disabled={!hasGps}
                  onClick={() =>
                    hasGps && handleFocusBus(bus.id, loc.latitude, loc.longitude)
                  }
                  className={cn(
                    "w-full text-left p-3 rounded-lg border transition-[border-color,background-color,box-shadow] duration-150 text-xs btn-tactile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    hasGps ? "cursor-pointer" : "cursor-default opacity-80",
                    isSelected
                      ? "border-primary ring-1 ring-primary bg-primary/8"
                      : "border-border hover:border-primary/40 bg-card"
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <span className="font-bold text-foreground text-xs flex items-center gap-1.5 min-w-0">
                      <BusIcon className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                      <span className="font-mono truncate">{bus.number}</span>
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs px-1.5 py-0 whitespace-nowrap shrink-0 font-mono",
                        isOnBreak
                          ? "bg-warning/12 text-warning border-warning/25"
                          : delay > 0
                            ? "bg-destructive/12 text-destructive-ink border-destructive/25"
                            : hasGps
                              ? "bg-success/12 text-success border-success/25"
                              : "bg-secondary text-muted-foreground border-border"
                      )}
                    >
                      {isOnBreak
                        ? "BREAK"
                        : delay > 0
                          ? `+${delay}m`
                          : hasGps
                            ? "LIVE"
                            : "IDLE"}
                    </Badge>
                  </div>

                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <div className="flex justify-between gap-2">
                      <span>Capacity</span>
                      <span className="font-medium text-foreground">
                        {bus.capacity} seats
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Driver</span>
                      <span
                        className="font-medium text-foreground truncate max-w-[140px]"
                        title={driverName || "Unassigned"}
                      >
                        {driverName || "Unassigned"}
                      </span>
                    </div>
                    {hasGps && (
                      <div className="flex justify-between text-primary-ink font-medium pt-1 border-t border-border/60 mt-1">
                        <span>
                          {Math.round(loc.speed)} km/h •{" "}
                          {Math.round(loc.heading)}°
                        </span>
                        <span>Locate →</span>
                      </div>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )
}
