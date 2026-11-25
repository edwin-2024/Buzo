import { useState, useEffect, useRef, useMemo, useCallback } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { motion, AnimatePresence } from "motion/react"
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
  type MarkerProps,
} from "react-leaflet"
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import { io, type Socket } from "socket.io-client"
import {
  LogOut,
  Navigation,
  MapPin,
  Play,
  Square,
  Loader2,
  Coffee,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Gauge,
  Radio,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Bus,
  ChevronRight,
  Users,
  Search,
  Check,
  X,
  RotateCcw,
  LocateFixed,
  Compass,
  WifiOff,
  SlidersHorizontal,
  RefreshCw,
} from "lucide-react"

import { useAuthStore } from "../stores/auth.store"
import { api } from "../lib/axios"
import { ModeToggle } from "../components/mode-toggle"

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000"
const WEB_URL = import.meta.env.VITE_WEB_URL || "http://localhost:5173"
const ADMIN_URL = import.meta.env.VITE_ADMIN_URL || "http://localhost:5174"
const BOARDED_STORAGE_KEY = "buzo-driver-boarded-v1"
const DEFAULT_MAP_CENTER: [number, number] = [12.9716, 77.5946]

// Fix Leaflet default marker icon paths safely
delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
})

interface StopItem {
  id?: string
  name: string
  latitude: number | string
  longitude: number | string
}

interface RouteStopItem {
  routeId?: string
  stopId: string
  order: number
  distanceFromStart?: number
  stop?: StopItem | null
}

interface TripItem {
  id: string
  busId: string
  routeId?: string
  departureTime: string
  arrivalTime?: string
  status: string
  bus?: {
    id?: string
    number?: string
    capacity?: number
  } | null
  route: {
    id?: string
    name: string
    stops?: RouteStopItem[]
  }
}

interface ValidRouteStop {
  stopId: string
  order: number
  distanceFromStart?: number
  lat: number
  lng: number
  name: string
  sortedIndex: number
}

interface LiveTelemetry {
  lat: number
  lng: number
  heading: number
  speed: number
  accuracy?: number
  updatedAt: number
}

interface DelayInfo {
  minutes: number
  reason: string
}

interface ManifestPassenger {
  bookingId: string
  seatNumber: number
  passengerName: string
  passengerEmail?: string
  paymentStatus: string
}

interface ManifestData {
  tripId: string
  routeName?: string
  busNumber?: string
  capacity?: number
  passengers: ManifestPassenger[]
}

type TelemetryMode = "simulator" | "gps"
type CockpitTab = "navigation" | "manifest"
type RosterFilter = "active" | "completed" | "all"

function getSortedStops(trip: TripItem | null | undefined): RouteStopItem[] {
  const stops = trip?.route?.stops
  if (!Array.isArray(stops)) return []
  return [...stops].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

function getValidStops(sortedStops: RouteStopItem[]): ValidRouteStop[] {
  const result: ValidRouteStop[] = []
  sortedStops.forEach((rs, sortedIndex) => {
    const lat = rs.stop ? Number.parseFloat(String(rs.stop.latitude)) : Number.NaN
    const lng = rs.stop ? Number.parseFloat(String(rs.stop.longitude)) : Number.NaN
    if (rs.stop && Number.isFinite(lat) && Number.isFinite(lng)) {
      result.push({
        stopId: rs.stopId || `${sortedIndex}`,
        order: rs.order ?? sortedIndex + 1,
        distanceFromStart: rs.distanceFromStart,
        lat,
        lng,
        name: rs.stop.name || `Station ${sortedIndex + 1}`,
        sortedIndex,
      })
    }
  })
  return result
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const raw = Math.atan2(lng2 - lng1, lat2 - lat1) * (180 / Math.PI)
  return ((raw % 360) + 360) % 360
}

function formatDepartureTime(value: string | undefined): string {
  if (!value) return "TBD"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "TBD"
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")
}

function normalizeManifestResponse(raw: unknown, fallbackTripId: string): ManifestData {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const listSource = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.passengers)
      ? obj.passengers
      : Array.isArray(obj.manifest)
        ? obj.manifest
        : Array.isArray(obj.bookings)
          ? obj.bookings
          : []

  const passengers: ManifestPassenger[] = listSource
    .map((entry, idx) => {
      const item = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>
      const seatObj = (item.seat && typeof item.seat === "object" ? item.seat : {}) as Record<
        string,
        unknown
      >
      const passengerObj = (
        item.passenger && typeof item.passenger === "object" ? item.passenger : {}
      ) as Record<string, unknown>

      const seatNum = Number(item.seatNumber ?? seatObj.seatNumber ?? 0)
      const passengerName = String(
        item.passengerName ?? passengerObj.name ?? item.name ?? "Passenger"
      )
      const passengerEmailRaw = item.passengerEmail ?? passengerObj.email
      const passengerEmail =
        typeof passengerEmailRaw === "string" && passengerEmailRaw.trim()
          ? passengerEmailRaw
          : undefined
      const paymentStatus = String(item.paymentStatus ?? "PENDING").toUpperCase()
      const bookingId = String(item.bookingId ?? item.id ?? `seat-${seatNum}-${idx}`)

      return {
        bookingId,
        seatNumber: Number.isFinite(seatNum) ? seatNum : 0,
        passengerName,
        passengerEmail,
        paymentStatus,
      }
    })
    .sort((a, b) => a.seatNumber - b.seatNumber)

  return {
    tripId: String(obj.tripId ?? fallbackTripId),
    routeName: typeof obj.routeName === "string" ? obj.routeName : undefined,
    busNumber: typeof obj.busNumber === "string" ? obj.busNumber : undefined,
    capacity: typeof obj.capacity === "number" ? obj.capacity : undefined,
    passengers,
  }
}

function loadBoardedStorage(): Record<string, Record<string, boolean>> {
  try {
    const raw = localStorage.getItem(BOARDED_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

// react-leaflet@5 resolves @types/leaflet@1.9.21 while driver uses 1.9.23 (Element vs HTMLElement on DivIconOptions.html)
type LeafletMarkerIcon = NonNullable<MarkerProps["icon"]>

function createStopDivIcon(
  orderLabel: number,
  state: "passed" | "current" | "final" | "upcoming"
): LeafletMarkerIcon {
  const bg =
    state === "passed"
      ? "#10b981"
      : state === "current"
        ? "#2563eb"
        : state === "final"
          ? "#ef4444"
          : "#1e293b"
  const ring = state === "current" ? "box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.35), 0 2px 6px rgba(0,0,0,0.3);" : "box-shadow: 0 2px 6px rgba(0,0,0,0.3);"

  return L.divIcon({
    className: "driver-stop-marker",
    html: `
      <div style="
        width: 24px;
        height: 24px;
        background: ${bg};
        color: #ffffff;
        border-radius: 9999px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
        border: 2px solid #ffffff;
        ${ring}
      ">${orderLabel}</div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  }) as unknown as LeafletMarkerIcon
}

function createCoachDivIcon(
  coachLabel: string,
  headingDeg: number,
  isOnBreak: boolean,
  hasDelay: boolean
): LeafletMarkerIcon {
  const bg = isOnBreak ? "#d97706" : hasDelay ? "#ef4444" : "#2563eb"
  const pillBg = isOnBreak ? "#78350f" : "#0f172a"
  const safeLabel = escapeHtml(coachLabel)

  return L.divIcon({
    className: "driver-coach-marker",
    html: `
      <div style="position: relative; display: flex; flex-direction: column; align-items: center;">
        <div style="
          position: absolute;
          top: -24px;
          background: ${pillBg};
          color: #ffffff;
          font-size: 10px;
          font-weight: 700;
          padding: 2px 6px;
          border-radius: 6px;
          white-space: nowrap;
          border: 1px solid rgba(255,255,255,0.22);
          box-shadow: 0 2px 6px rgba(0,0,0,0.35);
        ">${safeLabel}${isOnBreak ? " · BREAK" : ""}</div>
        <div style="
          width: 38px;
          height: 38px;
          border-radius: 9999px;
          background: ${bg};
          border: 3px solid #ffffff;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.45);
          display: flex;
          align-items: center;
          justify-content: center;
          transform: rotate(${headingDeg}deg);
          transition: transform 0.35s ease-out;
        ">
          ${
            isOnBreak
              ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="white" style="transform: rotate(-${headingDeg}deg);"><path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/></svg>`
              : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 19 21 12 17 5 21 12 2" fill="white"/></svg>`
          }
        </div>
      </div>
    `,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  }) as unknown as LeafletMarkerIcon
}

function MapViewportController({
  points,
  coachPosition,
  autoFollow,
  tripKey,
  fitRequestCount,
}: {
  points: [number, number][]
  coachPosition: [number, number] | null
  autoFollow: boolean
  tripKey: string
  fitRequestCount: number
}) {
  const map = useMap()
  const lastFitKeyRef = useRef<string>("")
  const lastFitTriggerRef = useRef<number>(0)

  useEffect(() => {
    const needsInitialFit = lastFitKeyRef.current !== tripKey
    const needsManualFit = fitRequestCount !== lastFitTriggerRef.current

    if ((needsInitialFit || needsManualFit) && points.length > 0) {
      if (points.length > 1) {
        const bounds = L.latLngBounds(points)
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 })
      } else if (points[0]) {
        map.setView(points[0], 13)
      }
      lastFitKeyRef.current = tripKey
      lastFitTriggerRef.current = fitRequestCount
    }
  }, [points, tripKey, fitRequestCount, map])

  useEffect(() => {
    if (autoFollow && coachPosition) {
      map.panTo(coachPosition, { animate: true, duration: 0.7 })
    }
  }, [autoFollow, coachPosition, map])

  return null
}

function getPaymentBadgeClass(status: string): string {
  switch (status) {
    case "PAID":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
    case "PENDING":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
    case "FAILED":
    case "REFUNDED":
      return "bg-destructive/15 text-destructive border-destructive/30"
    default:
      return "bg-secondary text-muted-foreground border-border"
  }
}

function getTripStatusBadgeClass(status: string): string {
  switch (status) {
    case "IN_PROGRESS":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
    case "BOARDING":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
    case "COMPLETED":
      return "bg-muted text-muted-foreground border-border"
    case "CANCELLED":
      return "bg-destructive/15 text-destructive border-destructive/30"
    default:
      return "bg-primary/10 text-primary border-primary/25"
  }
}

interface PassengerManifestPanelProps {
  tripId: string
  routeName?: string
  boardedMap: Record<string, boolean>
  onToggleBoarded: (tripId: string, bookingId: string) => void
  onManifestCountChange?: (tripId: string, total: number) => void
}

function PassengerManifestPanel({
  tripId,
  routeName,
  boardedMap,
  onToggleBoarded,
  onManifestCountChange,
}: PassengerManifestPanelProps) {
  const [searchQuery, setSearchQuery] = useState("")

  const {
    data: manifest,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["trip-manifest", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}/manifest`)
      return normalizeManifestResponse(data, tripId)
    },
    enabled: Boolean(tripId),
    retry: (failureCount, err: unknown) => {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404 || status === 403 || status === 401) return false
      return failureCount < 1
    },
  })

  useEffect(() => {
    if (manifest && onManifestCountChange) {
      onManifestCountChange(tripId, manifest.passengers.length)
    }
  }, [manifest, tripId, onManifestCountChange])

  const passengers = useMemo(() => manifest?.passengers ?? [], [manifest?.passengers])

  const filteredPassengers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return passengers
    return passengers.filter((p) => {
      const nameMatch = p.passengerName.toLowerCase().includes(q)
      const seatMatch = String(p.seatNumber).includes(q)
      const emailMatch = p.passengerEmail?.toLowerCase().includes(q) ?? false
      return nameMatch || seatMatch || emailMatch
    })
  }, [passengers, searchQuery])

  const boardedCount = useMemo(
    () => passengers.filter((p) => Boolean(boardedMap[p.bookingId])).length,
    [passengers, boardedMap]
  )

  const errorStatus = (error as { response?: { status?: number } } | null)?.response?.status
  const errorMessage =
    (error as { response?: { data?: { message?: string } }; message?: string } | null)?.response
      ?.data?.message ||
    (error as { message?: string } | null)?.message ||
    "Unable to load passenger manifest."

  return (
    <div className="space-y-4">
      {/* Header Stats & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-sm font-bold text-foreground truncate">
              {manifest?.routeName || routeName || "Passenger Manifest"}
            </h4>
            {manifest?.busNumber && (
              <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md bg-secondary border border-border text-muted-foreground shrink-0">
                Coach {manifest.busNumber}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tap any passenger row to mark curbside boarding status locally.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/25 text-primary font-bold text-xs tabular-nums">
            {boardedCount} / {passengers.length} Boarded
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            title="Refresh manifest"
            aria-label="Refresh passenger manifest"
            className="hud-tap-target px-3 rounded-xl bg-secondary hover:bg-secondary/80 border border-border text-foreground flex items-center justify-center transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter by seat # or passenger name..."
          aria-label="Filter passengers by seat number or name"
          className="w-full min-h-[48px] pl-10 pr-11 py-2 rounded-xl bg-background/80 border border-input text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-[border-color,box-shadow] duration-150"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            aria-label="Clear passenger search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* States */}
      {isLoading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-14 rounded-xl bg-secondary/60 border border-border/50 animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-border bg-secondary/40 p-6 text-center space-y-3">
          <div className="mx-auto w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-foreground">
              {errorStatus === 404
                ? "Manifest Not Available (404)"
                : "Could Not Load Passenger Manifest"}
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {errorStatus === 404
                ? "No manifest record was found for this trip yet. Check back once bookings are confirmed."
                : errorMessage}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            className="hud-tap-target inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 active:scale-[0.97] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry Fetch
          </button>
        </div>
      ) : passengers.length === 0 ? (
        <div className="rounded-xl border border-border/70 bg-secondary/30 p-8 text-center space-y-2">
          <Users className="w-8 h-8 text-muted-foreground mx-auto opacity-80" />
          <p className="text-sm font-bold text-foreground">No Passengers Booked Yet</p>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Reserved and paid passenger tickets for this schedule will appear here automatically.
          </p>
        </div>
      ) : filteredPassengers.length === 0 ? (
        <div className="rounded-xl border border-border/70 bg-secondary/30 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-foreground">
            No passengers matching &ldquo;{searchQuery}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="hud-tap-target px-4 py-2 rounded-xl bg-secondary border border-border text-xs font-bold hover:bg-secondary/80 cursor-pointer"
          >
            Clear Search
          </button>
        </div>
      ) : (
        <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
          {filteredPassengers.map((passenger) => {
            const isBoarded = Boolean(boardedMap[passenger.bookingId])
            return (
              <button
                key={passenger.bookingId}
                type="button"
                role="checkbox"
                aria-checked={isBoarded}
                onClick={() => onToggleBoarded(tripId, passenger.bookingId)}
                className={`hud-tap-target w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.985] cursor-pointer ${
                  isBoarded
                    ? "bg-emerald-500/10 border-emerald-500/35 text-foreground"
                    : "bg-card hover:bg-secondary/60 border-border/70 text-foreground"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {/* Curbside check indicator */}
                  <div
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                      isBoarded
                        ? "bg-emerald-500 border-emerald-500 text-white"
                        : "bg-background border-input text-transparent"
                    }`}
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                  </div>

                  {/* Seat badge */}
                  <div className="px-2.5 py-1 rounded-lg bg-secondary border border-border text-xs font-mono font-bold tabular-nums shrink-0 text-foreground">
                    #{passenger.seatNumber || "—"}
                  </div>

                  {/* Passenger Name & Email */}
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-semibold truncate ${
                        isBoarded ? "line-through opacity-80" : ""
                      }`}
                      title={passenger.passengerName}
                    >
                      {passenger.passengerName}
                    </div>
                    {passenger.passengerEmail && (
                      <div
                        className="text-[11px] text-muted-foreground truncate"
                        title={passenger.passengerEmail}
                      >
                        {passenger.passengerEmail}
                      </div>
                    )}
                  </div>
                </div>

                {/* Payment status & boarded label */}
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${getPaymentBadgeClass(
                      passenger.paymentStatus
                    )}`}
                  >
                    {passenger.paymentStatus}
                  </span>
                  <span
                    className={`hidden sm:inline-block text-[11px] font-bold whitespace-nowrap ${
                      isBoarded ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                    }`}
                  >
                    {isBoarded ? "Boarded" : "Mark"}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function DashboardPage() {
  const { user, logout, token } = useAuthStore()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [activeTrip, setActiveTrip] = useState<TripItem | null>(null)
  const [telemetryMode, setTelemetryMode] = useState<TelemetryMode>("simulator")
  const [speedKmh, setSpeedKmh] = useState<number>(60)
  const [isOnBreak, setIsOnBreak] = useState(false)
  const [currentStopIndex, setCurrentStopIndex] = useState(0)
  const [routeProgressPct, setRouteProgressPct] = useState(0)
  const [livePosition, setLivePosition] = useState<LiveTelemetry | null>(null)
  const [autoFollowMap, setAutoFollowMap] = useState(true)
  const [mapFitCount, setMapFitCount] = useState(0)

  const [isSocketConnected, setIsSocketConnected] = useState(false)
  const [activeDelay, setActiveDelay] = useState<DelayInfo | null>(null)
  const [customDelayMinutes, setCustomDelayMinutes] = useState("")
  const [customDelayReason, setCustomDelayReason] = useState("")

  const [cockpitTab, setCockpitTab] = useState<CockpitTab>("navigation")
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>("active")
  const [manifestDrawerTrip, setManifestDrawerTrip] = useState<TripItem | null>(null)
  const [concludeModalTrip, setConcludeModalTrip] = useState<TripItem | null>(null)
  const [isConcluding, setIsConcluding] = useState(false)

  const [simulationWarning, setSimulationWarning] = useState<string | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [gpsRetryNonce, setGpsRetryNonce] = useState(0)

  const [boardedByTrip, setBoardedByTrip] = useState<Record<string, Record<string, boolean>>>(
    loadBoardedStorage
  )
  const [manifestCounts, setManifestCounts] = useState<Record<string, number>>({})

  // Refs for interval / GPS watchers & real-time values
  const simulationRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const gpsWatchRef = useRef<number | null>(null)
  const isOnBreakRef = useRef(false)
  const activeDelayRef = useRef<DelayInfo | null>(null)
  const speedKmhRef = useRef(60)
  const socketRef = useRef<Socket | null>(null)
  const simProgressRef = useRef<{
    tripId: string
    validStopIndex: number
    segmentFraction: number
  } | null>(null)

  useEffect(() => {
    speedKmhRef.current = speedKmh
  }, [speedKmh])

  useEffect(() => {
    try {
      localStorage.setItem(BOARDED_STORAGE_KEY, JSON.stringify(boardedByTrip))
    } catch {
      // Ignore storage quota errors
    }
  }, [boardedByTrip])

  const { data: trips, isLoading } = useQuery<TripItem[]>({
    queryKey: ["my-trips"],
    queryFn: async () => {
      const { data } = await api.get("/trips/my-trips")
      return Array.isArray(data) ? data : []
    },
  })

  // Real-time Socket.IO connection tracking
  useEffect(() => {
    const socket = io(API_URL, {
      auth: { token },
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    })
    socketRef.current = socket

    const onConnect = () => setIsSocketConnected(true)
    const onDisconnect = () => setIsSocketConnected(false)
    const onConnectError = () => setIsSocketConnected(false)

    socket.on("connect", onConnect)
    socket.on("disconnect", onDisconnect)
    socket.on("connect_error", onConnectError)

    setIsSocketConnected(socket.connected)

    return () => {
      socket.off("connect", onConnect)
      socket.off("disconnect", onDisconnect)
      socket.off("connect_error", onConnectError)
      socket.disconnect()
      socketRef.current = null
      setIsSocketConnected(false)
    }
  }, [token])

  // Escape key dismissal for modals/drawers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (concludeModalTrip && !isConcluding) {
        setConcludeModalTrip(null)
      } else if (manifestDrawerTrip) {
        setManifestDrawerTrip(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [concludeModalTrip, isConcluding, manifestDrawerTrip])

  const clearTelemetryWatchers = useCallback(() => {
    if (simulationRef.current) {
      clearInterval(simulationRef.current)
      simulationRef.current = null
    }
    if (gpsWatchRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(gpsWatchRef.current)
      gpsWatchRef.current = null
    }
  }, [])

  const concludeTrip = useCallback(
    async (trip: TripItem) => {
      setIsConcluding(true)
      clearTelemetryWatchers()

      if (isOnBreakRef.current && socketRef.current?.connected) {
        socketRef.current.emit("bus:break", {
          busId: trip.busId,
          tripId: trip.id,
          onBreak: false,
        })
      }
      if (activeDelayRef.current && socketRef.current?.connected) {
        socketRef.current.emit("bus:delay", {
          busId: trip.busId,
          tripId: trip.id,
          delayMinutes: 0,
          reason: "Trip completed",
        })
      }

      simProgressRef.current = null
      isOnBreakRef.current = false
      activeDelayRef.current = null
      setIsOnBreak(false)
      setActiveDelay(null)
      setSimulationWarning(null)
      setGpsError(null)

      try {
        await api.patch(`/trips/${trip.id}`, { status: "COMPLETED" })
        setActiveTrip(null)
        setLivePosition(null)
        setConcludeModalTrip(null)
        queryClient.setQueryData<TripItem[]>(["my-trips"], (old) =>
          old ? old.map((t) => (t.id === trip.id ? { ...t, status: "COMPLETED" } : t)) : old
        )
      } catch (err) {
        console.error("Failed to mark trip completed:", err)
        setSimulationWarning(
          "Telemetry stopped, but server failed to update trip status. Retry concluding or verify network."
        )
        setActiveTrip(null)
        setLivePosition(null)
        setConcludeModalTrip(null)
      } finally {
        setIsConcluding(false)
      }
    },
    [clearTelemetryWatchers, queryClient]
  )

  // Active telemetry engine: Route Simulator or Device GPS
  useEffect(() => {
    clearTelemetryWatchers()

    if (!activeTrip) {
      return
    }

    const sortedStops = getSortedStops(activeTrip)
    const validStops = getValidStops(sortedStops)

    if (telemetryMode === "simulator") {
      setGpsError(null)

      if (validStops.length < 2) {
        setSimulationWarning(
          "Route requires at least 2 stations with valid coordinates to run Route Simulator. Switch to Device GPS mode or check stop coordinates."
        )
        return
      }

      setSimulationWarning(null)

      // Compute segment lengths & cumulative distances
      const segDistances: number[] = []
      const cumDistances: number[] = [0]
      let totalRouteKm = 0

      for (let i = 0; i < validStops.length - 1; i++) {
        const a = validStops[i]!
        const b = validStops[i + 1]!
        const dist = haversineKm(a.lat, a.lng, b.lat, b.lng)
        segDistances.push(dist)
        totalRouteKm += dist
        cumDistances.push(totalRouteKm)
      }

      // Restore or initialize simulation progress for this trip
      if (!simProgressRef.current || simProgressRef.current.tripId !== activeTrip.id) {
        simProgressRef.current = {
          tripId: activeTrip.id,
          validStopIndex: 0,
          segmentFraction: 0,
        }
      }

      const emitLocation = (
        lat: number,
        lng: number,
        heading: number,
        speed: number,
        forcePersist: boolean,
        tickCount: number
      ) => {
        setLivePosition({
          lat,
          lng,
          heading,
          speed,
          updatedAt: Date.now(),
        })

        const socketConnected = Boolean(socketRef.current?.connected)
        if (socketConnected && socketRef.current) {
          socketRef.current.emit("busLocationUpdate", {
            busId: activeTrip.busId,
            latitude: lat,
            longitude: lng,
            heading,
            speed,
            forcePersist,
          })
        }

        if (forcePersist || (!socketConnected && tickCount % 20 === 0)) {
          api
            .patch(`/buses/${activeTrip.busId}/location`, {
              latitude: lat,
              longitude: lng,
              heading,
              speed,
              forcePersist,
            })
            .catch(console.error)
        }
      }

      // Emit initial frame immediately so map and passengers sync without delay
      const initIdx = Math.min(simProgressRef.current.validStopIndex, validStops.length - 2)
      const initStopA = validStops[initIdx]!
      const initStopB = validStops[initIdx + 1]!
      const initLat =
        initStopA.lat + (initStopB.lat - initStopA.lat) * simProgressRef.current.segmentFraction
      const initLng =
        initStopA.lng + (initStopB.lng - initStopA.lng) * simProgressRef.current.segmentFraction
      const initHeading = computeBearingDeg(initStopA.lat, initStopA.lng, initStopB.lat, initStopB.lng)

      setCurrentStopIndex(initStopA.sortedIndex)
      emitLocation(
        initLat,
        initLng,
        initHeading,
        isOnBreakRef.current ? 0 : speedKmhRef.current,
        simProgressRef.current.segmentFraction === 0,
        0
      )

      let tickCount = 0

      simulationRef.current = setInterval(() => {
        if (!simProgressRef.current) return

        const state = simProgressRef.current
        const current = validStops[state.validStopIndex]
        const next = validStops[state.validStopIndex + 1]

        if (!current || !next) {
          void concludeTrip(activeTrip)
          return
        }

        const heading = computeBearingDeg(current.lat, current.lng, next.lat, next.lng)

        if (isOnBreakRef.current) {
          setLivePosition((prev) =>
            prev
              ? { ...prev, speed: 0, updatedAt: Date.now() }
              : { lat: current.lat, lng: current.lng, heading, speed: 0, updatedAt: Date.now() }
          )
          return
        }

        tickCount += 1
        const currentSpeed = speedKmhRef.current
        const stepKm = currentSpeed / 3600
        const segKm = segDistances[state.validStopIndex] ?? 0

        if (segKm <= 0.0005) {
          state.segmentFraction = 1
        } else {
          state.segmentFraction += stepKm / segKm
        }

        let arrivedAtStop = false

        if (state.segmentFraction >= 1) {
          state.segmentFraction = 0
          state.validStopIndex += 1
          arrivedAtStop = true

          const arrivedStop = validStops[state.validStopIndex]
          if (arrivedStop) {
            setCurrentStopIndex(arrivedStop.sortedIndex)
          }

          // Reached final terminal station
          if (state.validStopIndex >= validStops.length - 1) {
            const finalStop = validStops[validStops.length - 1]!
            setRouteProgressPct(100)
            emitLocation(finalStop.lat, finalStop.lng, heading, 0, true, tickCount)
            void concludeTrip(activeTrip)
            return
          }
        }

        const segStart = validStops[state.validStopIndex]!
        const segEnd = validStops[state.validStopIndex + 1]!
        const frac = state.segmentFraction
        const currentLat = segStart.lat + (segEnd.lat - segStart.lat) * frac
        const currentLng = segStart.lng + (segEnd.lng - segStart.lng) * frac
        const activeHeading = computeBearingDeg(segStart.lat, segStart.lng, segEnd.lat, segEnd.lng)

        const coveredKm =
          (cumDistances[state.validStopIndex] ?? 0) +
          (segDistances[state.validStopIndex] ?? 0) * frac
        const pct =
          totalRouteKm > 0
            ? Math.min(99, Math.round((coveredKm / totalRouteKm) * 100))
            : Math.round((state.validStopIndex / (validStops.length - 1)) * 100)
        setRouteProgressPct(pct)

        emitLocation(currentLat, currentLng, activeHeading, currentSpeed, arrivedAtStop, tickCount)
      }, 1000)

      return clearTelemetryWatchers
    }

    // Device GPS Mode
    setSimulationWarning(null)

    if (!("geolocation" in navigator)) {
      setGpsError("Device geolocation is not supported in this browser.")
      return
    }

    let lastCoord: { lat: number; lng: number } | null = null
    let lastHttpPersistAt = 0

    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        setGpsError(null)
        const { latitude, longitude, heading: rawHeading, speed: rawSpeedMs, accuracy } =
          position.coords

        const derivedHeading =
          typeof rawHeading === "number" && Number.isFinite(rawHeading)
            ? rawHeading
            : lastCoord
              ? computeBearingDeg(lastCoord.lat, lastCoord.lng, latitude, longitude)
              : 0

        const derivedSpeedKmh =
          isOnBreakRef.current
            ? 0
            : typeof rawSpeedMs === "number" && Number.isFinite(rawSpeedMs)
              ? Math.max(0, Math.round(rawSpeedMs * 3.6))
              : 0

        lastCoord = { lat: latitude, lng: longitude }

        setLivePosition({
          lat: latitude,
          lng: longitude,
          heading: derivedHeading,
          speed: derivedSpeedKmh,
          accuracy: typeof accuracy === "number" ? Math.round(accuracy) : undefined,
          updatedAt: Date.now(),
        })

        // Estimate nearest waypoint along sorted stops
        if (validStops.length > 0) {
          let nearest = validStops[0]!
          let minDist = Infinity
          let nearestIdx = 0
          validStops.forEach((s, i) => {
            const d = haversineKm(latitude, longitude, s.lat, s.lng)
            if (d < minDist) {
              minDist = d
              nearest = s
              nearestIdx = i
            }
          })
          setCurrentStopIndex(nearest.sortedIndex)
          if (validStops.length > 1) {
            setRouteProgressPct(Math.round((nearestIdx / (validStops.length - 1)) * 100))
          }
        }

        if (isOnBreakRef.current) return

        const socketConnected = Boolean(socketRef.current?.connected)
        if (socketConnected && socketRef.current) {
          socketRef.current.emit("busLocationUpdate", {
            busId: activeTrip.busId,
            latitude,
            longitude,
            heading: derivedHeading,
            speed: derivedSpeedKmh,
          })
        }

        const now = Date.now()
        const isFirstFix = lastHttpPersistAt === 0
        const shouldHttpPersist =
          isFirstFix || (!socketConnected && now - lastHttpPersistAt >= 15000)
        if (shouldHttpPersist) {
          lastHttpPersistAt = now
          api
            .patch(`/buses/${activeTrip.busId}/location`, {
              latitude,
              longitude,
              heading: derivedHeading,
              speed: derivedSpeedKmh,
              forcePersist: isFirstFix,
            })
            .catch(console.error)
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            "Location permission denied. Grant GPS access in browser settings or switch to Route Simulator."
          )
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError("GPS signal unavailable. Move to an open area or switch to Route Simulator.")
        } else {
          setGpsError("GPS fix timed out. Retrying or switch to Route Simulator.")
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    )

    return clearTelemetryWatchers
  }, [activeTrip, telemetryMode, gpsRetryNonce, clearTelemetryWatchers, concludeTrip])

  const startTripCockpit = (trip: TripItem) => {
    clearTelemetryWatchers()
    simProgressRef.current = {
      tripId: trip.id,
      validStopIndex: 0,
      segmentFraction: 0,
    }
    isOnBreakRef.current = false
    activeDelayRef.current = null
    setIsOnBreak(false)
    setActiveDelay(null)
    setCustomDelayMinutes("")
    setCustomDelayReason("")
    setCurrentStopIndex(0)
    setRouteProgressPct(0)
    setSimulationWarning(null)
    setGpsError(null)
    setCockpitTab("navigation")

    const sorted = getSortedStops(trip)
    const valid = getValidStops(sorted)
    if (valid[0]) {
      const next = valid[1]
      setLivePosition({
        lat: valid[0].lat,
        lng: valid[0].lng,
        heading: next ? computeBearingDeg(valid[0].lat, valid[0].lng, next.lat, next.lng) : 0,
        speed: telemetryMode === "simulator" ? speedKmhRef.current : 0,
        updatedAt: Date.now(),
      })
    } else {
      setLivePosition(null)
    }

    setActiveTrip({ ...trip, status: "IN_PROGRESS" })
    setMapFitCount((c) => c + 1)

    api
      .patch(`/trips/${trip.id}`, { status: "IN_PROGRESS" })
      .then(() => {
        queryClient.setQueryData<TripItem[]>(["my-trips"], (old) =>
          old ? old.map((t) => (t.id === trip.id ? { ...t, status: "IN_PROGRESS" } : t)) : old
        )
      })
      .catch(console.error)
  }

  const handleLogout = () => {
    clearTelemetryWatchers()
    logout()
    navigate("/login")
  }

  const toggleBreak = () => {
    if (!activeTrip) return
    const nextState = !isOnBreak
    setIsOnBreak(nextState)
    isOnBreakRef.current = nextState

    if (socketRef.current?.connected) {
      socketRef.current.emit("bus:break", {
        busId: activeTrip.busId,
        tripId: activeTrip.id,
        onBreak: nextState,
        reason: nextState ? "Driver rest break" : undefined,
      })
    }
  }

  const handleReportDelay = (minutes: number, reason: string) => {
    if (!activeTrip) return
    if (minutes <= 0) {
      activeDelayRef.current = null
      setActiveDelay(null)
      if (socketRef.current?.connected) {
        socketRef.current.emit("bus:delay", {
          busId: activeTrip.busId,
          tripId: activeTrip.id,
          delayMinutes: 0,
          reason: "On time",
        })
      }
      return
    }

    const cleanMinutes = Math.min(240, Math.max(1, Math.floor(minutes)))
    const cleanReason = reason.trim() || "Operational delay"
    const nextDelay = { minutes: cleanMinutes, reason: cleanReason }
    activeDelayRef.current = nextDelay
    setActiveDelay(nextDelay)
    if (socketRef.current?.connected) {
      socketRef.current.emit("bus:delay", {
        busId: activeTrip.busId,
        tripId: activeTrip.id,
        delayMinutes: cleanMinutes,
        reason: cleanReason,
      })
    }
  }

  const handleCustomDelaySubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const mins = Number.parseInt(customDelayMinutes, 10)
    if (!Number.isFinite(mins) || mins <= 0) return
    handleReportDelay(mins, customDelayReason || "Custom delay broadcast")
    setCustomDelayMinutes("")
    setCustomDelayReason("")
  }

  const handleToggleBoarded = useCallback((tripId: string, bookingId: string) => {
    setBoardedByTrip((prev) => {
      const tripBoarded = prev[tripId] ?? {}
      return {
        ...prev,
        [tripId]: {
          ...tripBoarded,
          [bookingId]: !tripBoarded[bookingId],
        },
      }
    })
  }, [])

  const handleManifestCountChange = useCallback((tripId: string, total: number) => {
    setManifestCounts((prev) => (prev[tripId] === total ? prev : { ...prev, [tripId]: total }))
  }, [])

  // Sorted stops & derived map geometry for activeTrip
  const activeSortedStops = useMemo(() => getSortedStops(activeTrip), [activeTrip])
  const activeValidStops = useMemo(() => getValidStops(activeSortedStops), [activeSortedStops])
  const routePolylinePoints = useMemo<[number, number][]>(
    () => activeValidStops.map((s) => [s.lat, s.lng]),
    [activeValidStops]
  )

  const currentStop = activeSortedStops[currentStopIndex]?.stop ?? null
  const nextStop = activeSortedStops[currentStopIndex + 1]?.stop ?? null

  const activeCoachPosition = useMemo<[number, number] | null>(
    () => (livePosition ? [livePosition.lat, livePosition.lng] : null),
    [livePosition]
  )

  const roundedHeading = livePosition ? Math.round(livePosition.heading / 5) * 5 : 0
  const coachLabel = activeTrip?.bus?.number || activeTrip?.busId || "COACH"
  const coachMarkerIcon = useMemo(
    () => createCoachDivIcon(coachLabel, roundedHeading, isOnBreak, Boolean(activeDelay)),
    [coachLabel, roundedHeading, isOnBreak, activeDelay]
  )

  const activeTripBoardedMap = useMemo(
    () => (activeTrip ? boardedByTrip[activeTrip.id] ?? {} : {}),
    [activeTrip, boardedByTrip]
  )
  const stopMarkers = useMemo(
    () =>
      activeValidStops.map((stopItem, idx) => {
        const isPassed = stopItem.sortedIndex < currentStopIndex
        const isCurrent = stopItem.sortedIndex === currentStopIndex
        const isLast = idx === activeValidStops.length - 1
        const markerState = isPassed
          ? "passed"
          : isCurrent
            ? "current"
            : isLast
              ? "final"
              : "upcoming"

        return {
          stopItem,
          icon: createStopDivIcon(stopItem.order, markerState),
        }
      }),
    [activeValidStops, currentStopIndex]
  )
  const activeTripBoardedCount = useMemo(
    () => Object.values(activeTripBoardedMap).filter(Boolean).length,
    [activeTripBoardedMap]
  )
  const activeTripManifestTotal = activeTrip ? manifestCounts[activeTrip.id] : undefined

  // Roster filtering
  const activeUpcomingCount = useMemo(
    () =>
      (trips ?? []).filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED").length,
    [trips]
  )
  const completedCount = useMemo(
    () =>
      (trips ?? []).filter((t) => t.status === "COMPLETED" || t.status === "CANCELLED").length,
    [trips]
  )
  const filteredTrips = useMemo(() => {
    if (!trips) return []
    if (rosterFilter === "active") {
      return trips.filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED")
    }
    if (rosterFilter === "completed") {
      return trips.filter((t) => t.status === "COMPLETED" || t.status === "CANCELLED")
    }
    return trips
  }, [trips, rosterFilter])

  const initialMapCenter: [number, number] =
    activeCoachPosition || routePolylinePoints[0] || DEFAULT_MAP_CENTER

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Top Cockpit Header */}
      <header className="border-b border-border/70 bg-card/95 backdrop-blur-xl sticky top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-xs shrink-0">
              <Navigation className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-base tracking-tight text-foreground">Buzo</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-secondary text-secondary-foreground border border-border">
                  Cockpit
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                In-Cab Transit Navigation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Real Socket Telemetry Status */}
            <div
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-semibold transition-colors ${
                isSocketConnected
                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400"
                  : "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400"
              }`}
              title={
                isSocketConnected
                  ? `Connected to ${API_URL}`
                  : `Disconnected from ${API_URL} — HTTP fallback active`
              }
            >
              {isSocketConnected ? (
                <Radio className="w-3.5 h-3.5 animate-pulse shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {isSocketConnected ? "Telemetry Live" : "Socket Offline"}
              </span>
            </div>

            {/* Portal Jumps */}
            <div className="hidden lg:flex items-center gap-1.5 border-l border-border/60 pl-3">
              <a
                href={WEB_URL}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-muted-foreground hover:text-foreground font-medium flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-secondary/70 transition-colors"
              >
                Passenger App <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
              <a
                href={ADMIN_URL}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-muted-foreground hover:text-foreground font-medium flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-secondary/70 transition-colors"
              >
                Admin Portal <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
            </div>

            <ModeToggle />

            {/* Driver Profile */}
            <div className="flex items-center gap-2 pl-1 min-w-0">
              <div className="h-9 w-9 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary shrink-0">
                {user?.name?.[0]?.toUpperCase() || "D"}
              </div>
              <div className="hidden sm:block text-left max-w-[140px]">
                <div
                  className="text-xs font-bold text-foreground leading-tight flex items-center gap-1 truncate"
                  title={user?.name || "Driver"}
                >
                  <span className="truncate">{user?.name || "Driver"}</span>
                  <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                </div>
                <div className="text-[10px] text-muted-foreground font-mono leading-tight">
                  {activeTrip ? "On Route" : "Standby"}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-xl transition-colors cursor-pointer"
              title="Sign out of Cockpit"
              aria-label="Sign out of Cockpit"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1 w-full space-y-6">
        {/* ACTIVE COCKPIT HUD */}
        <AnimatePresence>
          {activeTrip && (
            <motion.section
              key={activeTrip.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              aria-label="Active Driver Cockpit"
              className={`p-5 sm:p-6 rounded-2xl border transition-colors duration-200 hud-card space-y-5 ${
                isOnBreak
                  ? "bg-amber-950/15 border-amber-500/40 ring-1 ring-amber-500/25"
                  : "border-primary/35 ring-1 ring-primary/20"
              }`}
            >
              {/* HUD Header Row */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5 pb-5 border-b border-border/60">
                {/* Route & Status */}
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-primary/15 text-primary border border-primary/30 flex items-center gap-1.5">
                      <Bus className="w-3.5 h-3.5 shrink-0" />
                      <span>Coach {coachLabel}</span>
                    </span>
                    {isOnBreak ? (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/20 hud-phosphor-amber border border-amber-500/35 flex items-center gap-1.5">
                        <Coffee className="w-3.5 h-3.5 shrink-0" />
                        <span>Rest Break Active</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 hud-phosphor-emerald border border-emerald-500/30 flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 animate-pulse shrink-0" />
                        <span>Live En Route</span>
                      </span>
                    )}
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-secondary text-secondary-foreground border border-border">
                      {telemetryMode === "simulator" ? "Route Simulator" : "Device GPS"}
                    </span>
                    {activeDelay && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/35 flex items-center gap-1.5 tabular-nums">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>+{activeDelay.minutes}m Delay</span>
                      </span>
                    )}
                  </div>

                  <h2
                    className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight truncate"
                    title={activeTrip.route.name}
                  >
                    {activeTrip.route.name}
                  </h2>

                  <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                    <span>
                      Current:{" "}
                      <strong className="text-foreground">{currentStop?.name || "Depot"}</strong>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span>
                      Next Target:{" "}
                      <strong className="text-primary font-bold">
                        {nextStop?.name || "Terminal Station"}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Speedometer + Primary Cab Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 shrink-0">
                  <div className="flex items-center gap-3.5 px-4 py-3 rounded-2xl bg-secondary/70 border border-border/80">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        isOnBreak ? "bg-amber-500/20 text-amber-500" : "bg-primary/15 text-primary"
                      }`}
                    >
                      <Gauge className="w-7 h-7" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-muted-foreground">
                        Ground Speed
                      </p>
                      <div className="text-3xl font-black font-mono tabular-nums text-foreground tracking-tight leading-none mt-0.5">
                        {isOnBreak ? "0" : livePosition?.speed ?? (telemetryMode === "simulator" ? speedKmh : 0)}{" "}
                        <span className="text-xs font-semibold text-muted-foreground font-sans">
                          km/h
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      onClick={toggleBreak}
                      className={`hud-tap-target flex items-center justify-center gap-2 py-3 px-5 rounded-xl font-bold text-sm transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.97] shadow-sm cursor-pointer ${
                        isOnBreak
                          ? "bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold"
                          : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/35"
                      }`}
                    >
                      {isOnBreak ? (
                        <>
                          <Play className="h-4 w-4 fill-slate-950 shrink-0" />
                          <span>Resume Driving</span>
                        </>
                      ) : (
                        <>
                          <Coffee className="h-4 w-4 shrink-0" />
                          <span>Rest Break</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setConcludeModalTrip(activeTrip)}
                      className="hud-tap-target flex items-center justify-center gap-2 py-3 px-5 bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-xl font-bold text-sm transition-[transform,background-color] duration-150 ease-out active:scale-[0.97] shadow-sm cursor-pointer"
                    >
                      <Square className="h-4 w-4 fill-current shrink-0" />
                      <span>Conclude Trip</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Cockpit HUD Sub-Navigation Tabs */}
              <div
                role="tablist"
                aria-label="Cockpit views"
                className="inline-flex flex-wrap sm:flex-nowrap gap-1.5 p-1.5 rounded-2xl bg-secondary/70 border border-border/70"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={cockpitTab === "navigation"}
                  onClick={() => setCockpitTab("navigation")}
                  className={`hud-tap-target flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-[transform,background-color,color] duration-150 active:scale-[0.97] cursor-pointer ${
                    cockpitTab === "navigation"
                      ? "bg-card text-foreground shadow-sm border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Compass className="w-4 h-4 text-primary shrink-0" />
                  <span>Navigation &amp; Telemetry</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={cockpitTab === "manifest"}
                  onClick={() => setCockpitTab("manifest")}
                  className={`hud-tap-target flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-[transform,background-color,color] duration-150 active:scale-[0.97] cursor-pointer ${
                    cockpitTab === "manifest"
                      ? "bg-card text-foreground shadow-sm border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Users className="w-4 h-4 text-primary shrink-0" />
                  <span>Passenger Manifest</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums bg-primary/15 text-primary border border-primary/25">
                    {activeTripManifestTotal !== undefined
                      ? `${activeTripBoardedCount}/${activeTripManifestTotal}`
                      : activeTripBoardedCount}
                  </span>
                </button>
              </div>

              {cockpitTab === "manifest" ? (
                <div className="p-4 sm:p-5 rounded-2xl bg-secondary/25 border border-border/70">
                  <PassengerManifestPanel
                    tripId={activeTrip.id}
                    routeName={activeTrip.route.name}
                    boardedMap={activeTripBoardedMap}
                    onToggleBoarded={handleToggleBoarded}
                    onManifestCountChange={handleManifestCountChange}
                  />
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Dual Telemetry Mode + Speed Slider / GPS Status */}
                  <div className="p-4 rounded-2xl bg-secondary/45 border border-border/70 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-muted-foreground flex items-center gap-1.5 mr-1">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                          Telemetry Source
                        </span>
                        <div className="inline-flex p-1 rounded-xl bg-background/80 border border-border">
                          <button
                            type="button"
                            onClick={() => setTelemetryMode("simulator")}
                            className={`hud-tap-target px-3.5 py-2 rounded-lg text-xs font-bold transition-[transform,background-color,color] duration-150 active:scale-[0.97] cursor-pointer ${
                              telemetryMode === "simulator"
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            Route Simulator
                          </button>
                          <button
                            type="button"
                            onClick={() => setTelemetryMode("gps")}
                            className={`hud-tap-target px-3.5 py-2 rounded-lg text-xs font-bold transition-[transform,background-color,color] duration-150 active:scale-[0.97] cursor-pointer ${
                              telemetryMode === "gps"
                                ? "bg-primary text-primary-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            Device GPS
                          </button>
                        </div>
                      </div>

                      {telemetryMode === "simulator" ? (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 lg:max-w-md">
                          <label
                            htmlFor="sim-speed-slider"
                            className="text-xs font-semibold text-muted-foreground whitespace-nowrap"
                          >
                            Cruise Speed
                          </label>
                          <input
                            id="sim-speed-slider"
                            type="range"
                            min={30}
                            max={100}
                            step={5}
                            value={speedKmh}
                            onChange={(e) => setSpeedKmh(Number(e.target.value))}
                            className="w-full h-3 accent-primary cursor-pointer"
                          />
                          <span className="px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-mono font-bold tabular-nums text-foreground shrink-0 text-center min-w-[76px]">
                            {speedKmh} km/h
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2.5 text-xs">
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-background border border-border font-semibold">
                            <LocateFixed className="w-3.5 h-3.5 text-primary" />
                            {gpsError
                              ? "GPS Unavailable"
                              : livePosition?.accuracy
                                ? `GPS Locked (±${livePosition.accuracy}m)`
                                : "Acquiring GPS Signal..."}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Route Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-muted-foreground">
                          Route Progress
                        </span>
                        <span className="font-mono font-bold tabular-nums text-primary">
                          {routeProgressPct}% • Waypoint {currentStopIndex + 1} of{" "}
                          {Math.max(1, activeSortedStops.length)}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-background border border-border/60 overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-[width] duration-300 ease-out"
                          style={{ width: `${Math.max(2, routeProgressPct)}%` }}
                        />
                      </div>
                    </div>

                    {simulationWarning && (
                      <div
                        role="alert"
                        className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>{simulationWarning}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTelemetryMode("gps")}
                          className="hud-tap-target px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs shrink-0 cursor-pointer"
                        >
                          Switch to Device GPS
                        </button>
                      </div>
                    )}

                    {gpsError && telemetryMode === "gps" && (
                      <div
                        role="alert"
                        className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>{gpsError}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setGpsError(null)
                              setGpsRetryNonce((n) => n + 1)
                            }}
                            className="hud-tap-target px-3 py-1.5 rounded-lg bg-background border border-border text-foreground font-bold text-xs cursor-pointer"
                          >
                            Retry GPS
                          </button>
                          <button
                            type="button"
                            onClick={() => setTelemetryMode("simulator")}
                            className="hud-tap-target px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs cursor-pointer"
                          >
                            Use Simulator
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Live Mini-Map + Delay Reporting Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Live Cockpit Mini-Map */}
                    <div className="lg:col-span-7 relative z-0 isolate rounded-2xl overflow-hidden border border-border/80 bg-secondary/30 h-[320px] sm:h-[360px]">
                      {routePolylinePoints.length > 0 || activeCoachPosition ? (
                        <>
                          <MapContainer
                            center={initialMapCenter}
                            zoom={13}
                            scrollWheelZoom={true}
                            style={{ height: "100%", width: "100%" }}
                          >
                            <TileLayer
                              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                            />

                            <MapViewportController
                              points={routePolylinePoints}
                              coachPosition={activeCoachPosition}
                              autoFollow={autoFollowMap}
                              tripKey={activeTrip.id}
                              fitRequestCount={mapFitCount}
                            />

                            {routePolylinePoints.length > 1 && (
                              <>
                                <Polyline
                                  positions={routePolylinePoints}
                                  color="#1e3a8a"
                                  weight={8}
                                  opacity={0.25}
                                />
                                <Polyline
                                  positions={routePolylinePoints}
                                  color="#2563eb"
                                  weight={4.5}
                                  opacity={0.9}
                                />
                              </>
                            )}

                            {stopMarkers.map(({ stopItem, icon }, idx) => (
                              <Marker
                                key={`${stopItem.stopId}-${idx}`}
                                position={[stopItem.lat, stopItem.lng]}
                                icon={icon}
                              >
                                <Popup>
                                  <div className="text-xs space-y-0.5">
                                    <div className="font-bold text-slate-900">
                                      {stopItem.order}. {stopItem.name}
                                    </div>
                                    <div className="text-slate-600 font-mono tabular-nums">
                                      {stopItem.lat.toFixed(4)}, {stopItem.lng.toFixed(4)}
                                    </div>
                                  </div>
                                </Popup>
                              </Marker>
                            ))}

                            {activeCoachPosition && (
                              <Marker
                                position={activeCoachPosition}
                                icon={coachMarkerIcon}
                                zIndexOffset={1000}
                              >
                                <Popup>
                                  <div className="text-xs space-y-0.5">
                                    <div className="font-bold text-slate-900">
                                      Coach {coachLabel}
                                    </div>
                                    <div className="text-slate-600 font-mono tabular-nums">
                                      {activeCoachPosition[0].toFixed(4)},{" "}
                                      {activeCoachPosition[1].toFixed(4)} •{" "}
                                      {Math.round(livePosition?.heading ?? 0)}°
                                    </div>
                                  </div>
                                </Popup>
                              </Marker>
                            )}
                          </MapContainer>

                          {/* Floating Map Controls */}
                          <div className="absolute top-3 right-3 z-[1000] flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setAutoFollowMap((prev) => !prev)}
                              className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border shadow-md backdrop-blur-md flex items-center gap-1.5 transition-[transform,background-color] active:scale-[0.97] cursor-pointer ${
                                autoFollowMap
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-card/90 text-foreground border-border"
                              }`}
                            >
                              <LocateFixed className="w-3.5 h-3.5" />
                              <span>{autoFollowMap ? "Following Coach" : "Free Pan"}</span>
                            </button>
                            {routePolylinePoints.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAutoFollowMap(false)
                                  setMapFitCount((c) => c + 1)
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border border-border bg-card/90 text-foreground shadow-md backdrop-blur-md hover:bg-secondary transition-[transform,background-color] active:scale-[0.97] cursor-pointer"
                              >
                                Fit Route
                              </button>
                            )}
                          </div>

                          {/* Floating Telemetry Coordinates Pill */}
                          {livePosition && (
                            <div className="absolute bottom-3 left-3 z-[1000] px-3 py-1.5 rounded-xl bg-slate-950/85 text-slate-100 border border-white/15 text-[11px] font-mono tabular-nums shadow-md backdrop-blur-md">
                              {livePosition.lat.toFixed(4)}, {livePosition.lng.toFixed(4)} •{" "}
                              {Math.round(livePosition.heading)}°
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-2">
                          <MapPin className="w-8 h-8 text-muted-foreground" />
                          <p className="text-sm font-bold text-foreground">
                            No Route Coordinates Available
                          </p>
                          <p className="text-xs text-muted-foreground max-w-xs">
                            Switch to Device GPS or add coordinates to route stops in Admin to
                            visualize the live map.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Delay Reporting & Custom Delay Controls */}
                    <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-secondary/35 border border-border/70 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-primary shrink-0" />
                            <span className="text-xs font-bold text-foreground">
                              Delay Broadcast
                            </span>
                          </div>
                          {activeDelay ? (
                            <button
                              type="button"
                              onClick={() => handleReportDelay(0, "On time")}
                              className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Clear &amp; Mark On-Time
                            </button>
                          ) : (
                            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> On Schedule
                            </span>
                          )}
                        </div>

                        {!isSocketConnected && (
                          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] font-medium">
                            Socket offline — delay status updates locally but cannot reach live passenger radar until reconnected.
                          </div>
                        )}

                        {activeDelay && (
                          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs font-medium flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <AlertTriangle className="h-4 w-4 shrink-0" />
                              <span className="truncate">
                                <strong className="tabular-nums">+{activeDelay.minutes}m</strong>:{" "}
                                {activeDelay.reason}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleReportDelay(0, "On time")}
                              className="px-2.5 py-1.5 rounded-lg bg-background text-foreground border border-border text-xs font-bold shrink-0 hover:bg-secondary cursor-pointer"
                            >
                              Reset
                            </button>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          {[
                            { min: 5, label: "+5m Traffic", reason: "Heavy Traffic Congestion" },
                            { min: 10, label: "+10m Signal", reason: "Traffic Signal Delays" },
                            { min: 15, label: "+15m Road Work", reason: "Road Works & Construction" },
                            { min: 30, label: "+30m Detour", reason: "Detour / Adverse Weather" },
                          ].map((item) => {
                            const isCurrent = activeDelay?.minutes === item.min
                            return (
                              <button
                                key={item.min}
                                type="button"
                                onClick={() => handleReportDelay(item.min, item.reason)}
                                className={`hud-tap-target py-2.5 px-3 rounded-xl text-xs font-bold border transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] cursor-pointer ${
                                  isCurrent
                                    ? "bg-red-600 text-white border-red-500 shadow-sm"
                                    : "bg-card hover:bg-primary hover:text-primary-foreground border-border hover:border-primary"
                                }`}
                              >
                                {item.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      {/* Custom Delay Form */}
                      <form
                        onSubmit={handleCustomDelaySubmit}
                        className="pt-3 border-t border-border/60 space-y-2.5"
                      >
                        <p className="text-[11px] font-bold text-muted-foreground">
                          Custom Delay Alert
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="number"
                            min={1}
                            max={240}
                            inputMode="numeric"
                            placeholder="Mins"
                            aria-label="Custom delay minutes"
                            value={customDelayMinutes}
                            onChange={(e) => setCustomDelayMinutes(e.target.value)}
                            className="col-span-1 min-h-[48px] px-3 py-2 rounded-xl bg-background border border-input text-sm font-mono tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                          <input
                            type="text"
                            maxLength={120}
                            placeholder="Reason (e.g., Toll queue)"
                            aria-label="Custom delay reason"
                            value={customDelayReason}
                            onChange={(e) => setCustomDelayReason(e.target.value)}
                            className="col-span-2 min-h-[48px] px-3 py-2 rounded-xl bg-background border border-input text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={
                            !customDelayMinutes || Number.parseInt(customDelayMinutes, 10) <= 0
                          }
                          className="hud-tap-target w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:opacity-45 cursor-pointer"
                        >
                          Broadcast Custom Delay
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Sorted Waypoint Sequence Grid */}
                  <div className="pt-4 border-t border-border/60 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-muted-foreground">
                        Route Waypoint Sequence ({activeSortedStops.length}{" "}
                        {activeSortedStops.length === 1 ? "station" : "stations"})
                      </p>
                      <span className="text-xs text-muted-foreground font-mono tabular-nums">
                        Waypoint {Math.min(currentStopIndex + 1, Math.max(1, activeSortedStops.length))}{" "}
                        of {Math.max(1, activeSortedStops.length)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                      {activeSortedStops.map((rs, idx) => {
                        const isPassed = idx < currentStopIndex
                        const isCurrent = idx === currentStopIndex

                        return (
                          <div
                            key={`${rs.stopId}-${idx}`}
                            className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 transition-colors ${
                              isCurrent
                                ? "bg-primary/10 border-primary text-foreground font-bold shadow-xs"
                                : isPassed
                                  ? "bg-secondary/40 border-border/50 text-muted-foreground"
                                  : "bg-card border-border/70 text-foreground"
                            }`}
                          >
                            <div className="relative flex items-center justify-center shrink-0">
                              {isPassed ? (
                                <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                                  <CheckCircle2 className="w-4 h-4" />
                                </div>
                              ) : isCurrent ? (
                                <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center text-primary-foreground font-bold text-[11px] tabular-nums">
                                  {rs.order ?? idx + 1}
                                </div>
                              ) : (
                                <div className="w-6 h-6 rounded-full bg-secondary text-muted-foreground flex items-center justify-center text-[11px] font-mono tabular-nums border border-border">
                                  {rs.order ?? idx + 1}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div
                                className="truncate font-semibold"
                                title={rs.stop?.name || "Station"}
                              >
                                {rs.stop?.name || "Station"}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {isCurrent ? "Current / En Route" : isPassed ? "Departed" : "Upcoming"}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )}
            </motion.section>
          )}
        </AnimatePresence>

        {/* ASSIGNED TRIPS ROSTER */}
        <section aria-label="Assigned Transit Schedules" className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                Assigned Transit Schedules
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Inspect passenger manifests curbside or launch live in-cab telemetry.
              </p>
            </div>

            {/* Roster Filter Tabs */}
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-secondary/70 border border-border/70 self-start md:self-auto">
              {(
                [
                  { id: "active", label: "Active / Upcoming", count: activeUpcomingCount },
                  { id: "completed", label: "Completed", count: completedCount },
                  { id: "all", label: "All", count: trips?.length ?? 0 },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRosterFilter(tab.id)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-[transform,background-color,color] duration-150 active:scale-[0.97] cursor-pointer ${
                    rosterFilter === tab.id
                      ? "bg-card text-foreground shadow-xs border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-secondary text-[10px] font-mono tabular-nums text-muted-foreground">
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 space-y-3">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-xs text-muted-foreground">Retrieving duty schedules...</p>
            </div>
          ) : !trips || trips.length === 0 ? (
            <div className="hud-card rounded-2xl p-10 sm:p-12 text-center space-y-4">
              <div className="mx-auto w-16 h-16 bg-secondary/80 rounded-2xl flex items-center justify-center border border-border/60">
                <MapPin className="h-8 w-8 text-muted-foreground" />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h2 className="text-lg font-bold text-foreground">
                  No Trips Assigned to Your Cockpit
                </h2>
                <p className="text-xs text-muted-foreground">
                  You currently have no scheduled trips. An administrator can assign upcoming trips
                  to your coach from the Buzo Admin Command Center.
                </p>
              </div>
              <div>
                <a
                  href={`${ADMIN_URL}/trips`}
                  target="_blank"
                  rel="noreferrer"
                  className="hud-tap-target inline-flex items-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Open Admin Trip Scheduler{" "}
                  <ExternalLink className="w-3 h-3 ml-0.5" />
                </a>
              </div>
            </div>
          ) : filteredTrips.length === 0 ? (
            <div className="hud-card rounded-2xl p-8 text-center space-y-3">
              <p className="text-sm font-bold text-foreground">
                No {rosterFilter === "active" ? "active or upcoming" : "completed"} trips found
              </p>
              <button
                type="button"
                onClick={() => setRosterFilter("all")}
                className="hud-tap-target px-4 py-2 rounded-xl bg-secondary border border-border text-xs font-bold hover:bg-secondary/80 cursor-pointer"
              >
                Show All {trips.length} {trips.length === 1 ? "Trip" : "Trips"}
              </button>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {filteredTrips.map((trip) => {
                const isActive = activeTrip?.id === trip.id
                const sortedTripStops = getSortedStops(trip)
                const isCompleted = trip.status === "COMPLETED"
                const isCancelled = trip.status === "CANCELLED"
                const isFinished = isCompleted || isCancelled

                return (
                  <div
                    key={trip.id}
                    className={`hud-card rounded-2xl overflow-hidden transition-colors duration-200 flex flex-col justify-between ${
                      isActive
                        ? "border-primary ring-1 ring-primary shadow-lg shadow-primary/10"
                        : "hover:border-primary/50"
                    }`}
                  >
                    <div>
                      <div
                        className={`px-5 py-4 border-b border-border/60 flex justify-between items-center gap-2 ${
                          isActive ? "bg-primary/10" : "bg-secondary/30"
                        }`}
                      >
                        <span
                          className="font-bold text-foreground text-sm flex items-center gap-2 min-w-0"
                          title={trip.route?.name}
                        >
                          <Bus className="w-4 h-4 text-primary shrink-0" />
                          <span className="truncate">{trip.route?.name || "Assigned Route"}</span>
                        </span>
                        <span
                          className={`px-2.5 py-0.5 text-[10px] font-bold rounded-full border shrink-0 whitespace-nowrap ${getTripStatusBadgeClass(
                            trip.status
                          )}`}
                        >
                          {trip.status}
                        </span>
                      </div>

                      <div className="p-5 space-y-4">
                        <div className="grid grid-cols-2 gap-3 text-xs bg-secondary/40 p-3 rounded-xl border border-border/50">
                          <div>
                            <p className="text-[11px] font-semibold text-muted-foreground">
                              Scheduled Dep
                            </p>
                            <p className="font-bold tabular-nums text-foreground mt-0.5">
                              {formatDepartureTime(trip.departureTime)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] font-semibold text-muted-foreground">
                              Assigned Coach
                            </p>
                            <p className="font-mono font-bold text-foreground mt-0.5 truncate">
                              {trip.bus?.number || trip.busId}
                            </p>
                          </div>
                        </div>

                        {/* Sorted stops summary */}
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold text-muted-foreground">
                            Route Stations ({sortedTripStops.length})
                          </p>
                          <div className="h-28 overflow-y-auto bg-secondary/30 rounded-xl p-2.5 border border-border/50 space-y-1 text-xs">
                            {sortedTripStops.length === 0 ? (
                              <p className="text-muted-foreground py-2 text-center">
                                No stops assigned
                              </p>
                            ) : (
                              sortedTripStops.map((rs, idx) => (
                                <div
                                  key={`${rs.stopId}-${idx}`}
                                  className="flex items-center gap-2 py-0.5 text-muted-foreground min-w-0"
                                >
                                  <span className="w-4 h-4 rounded-full bg-secondary border border-border text-[10px] font-mono tabular-nums flex items-center justify-center shrink-0 text-foreground">
                                    {rs.order ?? idx + 1}
                                  </span>
                                  <span
                                    className="truncate"
                                    title={rs.stop?.name || `Stop ${idx + 1}`}
                                  >
                                    {rs.stop?.name || `Stop ${idx + 1}`}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Card Footer Controls */}
                    <div className="px-5 pb-5 pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setManifestDrawerTrip(trip)}
                        className="hud-tap-target px-3.5 py-2.5 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground border border-border text-xs font-bold flex items-center justify-center gap-1.5 transition-[transform,background-color] duration-150 active:scale-[0.97] shrink-0 cursor-pointer"
                        title="View passenger boarding manifest"
                      >
                        <Users className="w-3.5 h-3.5 text-primary" />
                        <span>Manifest</span>
                      </button>

                      <div className="flex-1 min-w-0">
                        {isActive ? (
                          <div className="hud-tap-target px-3 py-2.5 rounded-xl bg-primary/15 border border-primary/30 text-center text-xs font-bold text-primary flex items-center justify-center">
                            Active in HUD ↑
                          </div>
                        ) : activeTrip ? (
                          <button
                            type="button"
                            disabled
                            className="hud-tap-target w-full py-2.5 px-3 bg-secondary text-muted-foreground rounded-xl font-medium text-xs cursor-not-allowed opacity-70"
                          >
                            Another trip active
                          </button>
                        ) : isCancelled ? (
                          <button
                            type="button"
                            disabled
                            className="hud-tap-target w-full py-2.5 px-3 bg-secondary text-muted-foreground rounded-xl font-semibold text-xs cursor-not-allowed opacity-75"
                          >
                            Trip Cancelled
                          </button>
                        ) : isFinished ? (
                          <button
                            type="button"
                            onClick={() => startTripCockpit(trip)}
                            className="hud-tap-target w-full flex items-center justify-center gap-1.5 py-2.5 px-3 bg-secondary hover:bg-primary hover:text-primary-foreground text-foreground border border-border rounded-xl font-bold text-xs transition-[transform,background-color,color] duration-150 active:scale-[0.97] cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                            <span>Re-run Demo</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startTripCockpit(trip)}
                            className="hud-tap-target w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl font-bold text-xs transition-[transform,background-color] duration-150 active:scale-[0.97] shadow-sm cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5 fill-current shrink-0" />
                            <span>
                              {trip.status === "IN_PROGRESS"
                                ? "Resume Cockpit"
                                : "Start Cockpit"}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </main>

      {/* QUICK-VIEW PASSENGER MANIFEST DRAWER */}
      <AnimatePresence>
        {manifestDrawerTrip && (
          <div className="fixed inset-0 z-[1150] flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
              onClick={() => setManifestDrawerTrip(null)}
              className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="manifest-drawer-title"
              initial={{ transform: "translateX(100%)" }}
              animate={{ transform: "translateX(0%)" }}
              exit={{ transform: "translateX(100%)" }}
              transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
              className="relative z-10 w-full max-w-lg bg-card border-l border-border shadow-2xl h-full flex flex-col"
            >
              <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-primary/15 text-primary shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3
                      id="manifest-drawer-title"
                      className="text-base font-bold text-foreground truncate"
                    >
                      Curbside Boarding Manifest
                    </h3>
                    <p className="text-xs text-muted-foreground truncate">
                      {manifestDrawerTrip.route?.name} • Dep{" "}
                      {formatDepartureTime(manifestDrawerTrip.departureTime)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setManifestDrawerTrip(null)}
                  aria-label="Close manifest drawer"
                  className="hud-tap-target px-3 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto flex-1">
                <PassengerManifestPanel
                  tripId={manifestDrawerTrip.id}
                  routeName={manifestDrawerTrip.route?.name}
                  boardedMap={boardedByTrip[manifestDrawerTrip.id] ?? {}}
                  onToggleBoarded={handleToggleBoarded}
                  onManifestCountChange={handleManifestCountChange}
                />
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* IN-CAB CONCLUDE TRIP CONFIRMATION MODAL */}
      <AnimatePresence>
        {concludeModalTrip && (
          <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              onClick={() => {
                if (!isConcluding) setConcludeModalTrip(null)
              }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            />

            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="conclude-modal-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
              className="relative z-10 w-full max-w-md hud-card rounded-2xl p-6 space-y-5 shadow-2xl border border-border"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-destructive/15 border border-destructive/30 text-destructive flex items-center justify-center shrink-0">
                  <Square className="w-5 h-5 fill-current" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3
                    id="conclude-modal-title"
                    className="text-lg font-extrabold text-foreground"
                  >
                    Conclude Trip &amp; Release Coach?
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    This stops live telemetry transmission and marks{" "}
                    <strong className="text-foreground">
                      {concludeModalTrip.route?.name}
                    </strong>{" "}
                    (Coach{" "}
                    <span className="font-mono">
                      {concludeModalTrip.bus?.number || concludeModalTrip.busId}
                    </span>
                    ) as completed.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-secondary/50 border border-border/70 flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-medium">Progress Logged</span>
                <span className="font-mono font-bold tabular-nums text-foreground">
                  {routeProgressPct}% • Waypoint {currentStopIndex + 1} /{" "}
                  {Math.max(1, activeSortedStops.length)}
                </span>
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isConcluding}
                  onClick={() => setConcludeModalTrip(null)}
                  className="hud-tap-target flex-1 py-3 px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground border border-border text-sm font-bold transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
                >
                  Keep Driving
                </button>
                <button
                  type="button"
                  disabled={isConcluding}
                  onClick={() => void concludeTrip(concludeModalTrip)}
                  className="hud-tap-target flex-1 py-3 px-4 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground text-sm font-bold flex items-center justify-center gap-2 transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:opacity-50 cursor-pointer"
                >
                  {isConcluding && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isConcluding ? "Concluding..." : "Confirm & Release"}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}
