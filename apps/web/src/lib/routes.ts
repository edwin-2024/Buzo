import { resolveSeatPricing, type SeatPricingInput } from "./seat-pricing"

export interface Stop {
  id: string
  name: string
  latitude?: number | string
  longitude?: number | string
}

export interface RouteStop {
  stopId: string
  order: number
  distanceFromStart?: number
  stop?: Stop
}

export interface TripSeat extends SeatPricingInput {
  id: string
  seatNumber: number
  status: "AVAILABLE" | "RESERVED" | "BOOKED"
}

export type TripStatus =
  | "SCHEDULED"
  | "BOARDING"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"

export interface Trip {
  id: string
  busId: string
  departureTime: string
  arrivalTime: string
  status: TripStatus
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

export interface BusLocation {
  busId: string
  latitude: number | string
  longitude: number | string
  speed?: number
  heading?: number | null
  updatedAt?: string
}

export interface DelayInfo {
  delayMinutes: number
  reason?: string
  timestamp: string
}

export interface BreakInfo {
  busId: string
  tripId?: string
  onBreak: boolean
  reason?: string
  timestamp: string
}

export function getOrderedStops(trip: Pick<Trip, "route"> | null | undefined): RouteStop[] {
  const raw = trip?.route?.stops ?? trip?.route?.routeStops ?? []
  return [...raw].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

export function getTripFareRange(
  trip: Pick<Trip, "seats" | "bus"> | null | undefined
): { minPrice: number; maxPrice: number } {
  const allSeats = Array.isArray(trip?.seats) ? trip.seats : []
  const availableSeats = allSeats.filter((s) => s.status === "AVAILABLE")
  const seatList = availableSeats.length > 0 ? availableSeats : allSeats
  const prices =
    seatList.length > 0
      ? seatList.map((s) => resolveSeatPricing(s, s.seatNumber).price)
      : Array.from(
          { length: trip?.bus?.capacity || 40 },
          (_, idx) => resolveSeatPricing(null, idx + 1).price
        )

  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)
  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    return { minPrice: 599, maxPrice: 749 }
  }
  return { minPrice, maxPrice }
}

export function getTripLowestFare(
  trip: Pick<Trip, "seats" | "bus"> | null | undefined
): number {
  return getTripFareRange(trip).minPrice
}

export function extractOriginDestination(
  trip: Pick<Trip, "route"> | null | undefined
): { origin: string; destination: string } {
  const sortedStops = getOrderedStops(trip)
  const firstStopName = sortedStops[0]?.stop?.name
  const lastStopName = sortedStops[sortedStops.length - 1]?.stop?.name

  if (firstStopName && lastStopName) {
    return { origin: firstStopName, destination: lastStopName }
  }

  const routeName = typeof trip?.route?.name === "string" ? trip.route.name : ""
  const parts = routeName
    .split(/\s*(?:->|→|—|–|-|\bto\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)

  if (parts.length >= 2) {
    return { origin: parts[0], destination: parts[parts.length - 1] }
  }

  return {
    origin: firstStopName || parts[0] || "Departure Station",
    destination: lastStopName || "Arrival Terminal",
  }
}
