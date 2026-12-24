export interface StopItem {
  id?: string
  name: string
  latitude: number | string
  longitude: number | string
}

export interface RouteStopItem {
  routeId?: string
  stopId: string
  order: number
  distanceFromStart?: number
  stop?: StopItem | null
}

export interface TripItem {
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

export interface ValidRouteStop {
  stopId: string
  order: number
  distanceFromStart?: number
  lat: number
  lng: number
  name: string
  sortedIndex: number
}

export interface LiveTelemetry {
  lat: number
  lng: number
  heading: number
  speed: number
  accuracy?: number
  updatedAt: number
}

export interface DelayInfo {
  minutes: number
  reason: string
}

export interface ManifestPassenger {
  bookingId: string
  seatNumber: number
  passengerName: string
  passengerEmail?: string
  paymentStatus: string
}

export interface ManifestData {
  tripId: string
  routeName?: string
  busNumber?: string
  capacity?: number
  passengers: ManifestPassenger[]
}

export type TelemetryMode = "simulator" | "gps"
export type CockpitTab = "navigation" | "manifest"
export type RosterFilter = "active" | "completed" | "all"

export interface LocationPayload {
  busId: string
  latitude: number
  longitude: number
  heading: number
  speed: number
  forcePersist?: boolean
}

export interface TripStatusPatch {
  tripId: string
  status: string
}
