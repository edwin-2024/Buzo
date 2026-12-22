import type { RouteStopItem, TripItem, ValidRouteStop } from "@/types/driver"

export const DEFAULT_MAP_CENTER: [number, number] = [12.9716, 77.5946]

export interface RouteDistances {
  segDistances: number[]
  cumDistances: number[]
  totalRouteKm: number
}

export interface RouteProjection {
  nearestSortedIndex: number
  progressPct: number
  remainingKm: number
}

export function getSortedStops(trip: TripItem | null | undefined): RouteStopItem[] {
  const stops = trip?.route?.stops
  if (!Array.isArray(stops)) return []
  return [...stops].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

export function getValidStops(sortedStops: RouteStopItem[]): ValidRouteStop[] {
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

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

export function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = (lat1 * Math.PI) / 180
  const phi2 = (lat2 * Math.PI) / 180
  const dLambda = ((lng2 - lng1) * Math.PI) / 180
  const y = Math.sin(dLambda) * Math.cos(phi2)
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda)
  const theta = Math.atan2(y, x)
  return ((theta * 180) / Math.PI + 360) % 360
}

export function compassDirection(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const
  const idx = Math.round(normalized / 45) % 8
  return dirs[idx] ?? "N"
}

export function formatDepartureTime(value: string | undefined): string {
  if (!value) return "TBD"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "TBD"
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

export function formatEtaMinutes(remainingKm: number | null, speedKmh: number): string {
  if (remainingKm === null || !Number.isFinite(remainingKm)) return "—"
  if (remainingKm <= 0.1) return "Arriving"
  const effectiveSpeed = speedKmh >= 5 ? speedKmh : 0
  if (effectiveSpeed <= 0) return "Paused"
  const mins = Math.max(1, Math.round((remainingKm / effectiveSpeed) * 60))
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60)
    const rem = mins % 60
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`
  }
  return `${mins} min`
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")
}

export function computeRouteDistances(validStops: ValidRouteStop[]): RouteDistances {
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

  return { segDistances, cumDistances, totalRouteKm }
}

/**
 * Projects a GPS coordinate onto the closest route segment in local equirectangular
 * coordinates so route progress & remaining distance advance smoothly between stops.
 */
export function projectOntoRoute(
  lat: number,
  lng: number,
  validStops: ValidRouteStop[],
  distances: RouteDistances
): RouteProjection {
  if (validStops.length === 0) {
    return { nearestSortedIndex: 0, progressPct: 0, remainingKm: 0 }
  }
  if (validStops.length === 1) {
    const only = validStops[0]!
    return {
      nearestSortedIndex: only.sortedIndex,
      progressPct: 0,
      remainingKm: haversineKm(lat, lng, only.lat, only.lng),
    }
  }

  const cosLat = Math.cos((lat * Math.PI) / 180)
  const kmPerDegLat = 111.32
  const kmPerDegLng = 111.32 * cosLat

  let bestDistSq = Number.POSITIVE_INFINITY
  let bestCoveredKm = 0
  let bestSegmentIdx = 0
  let bestT = 0

  for (let i = 0; i < validStops.length - 1; i++) {
    const a = validStops[i]!
    const b = validStops[i + 1]!
    const ax = (a.lng - lng) * kmPerDegLng
    const ay = (a.lat - lat) * kmPerDegLat
    const bx = (b.lng - lng) * kmPerDegLng
    const by = (b.lat - lat) * kmPerDegLat

    const abx = bx - ax
    const aby = by - ay
    const abLenSq = abx * abx + aby * aby

    let t = 0
    if (abLenSq > 1e-10) {
      t = -(ax * abx + ay * aby) / abLenSq
      t = Math.max(0, Math.min(1, t))
    }

    const px = ax + abx * t
    const py = ay + aby * t
    const distSq = px * px + py * py

    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestSegmentIdx = i
      bestT = t
      bestCoveredKm =
        (distances.cumDistances[i] ?? 0) + (distances.segDistances[i] ?? 0) * t
    }
  }

  const progressPct =
    distances.totalRouteKm > 0
      ? Math.max(0, Math.min(100, Math.round((bestCoveredKm / distances.totalRouteKm) * 100)))
      : 0
  const remainingKm = Math.max(0, distances.totalRouteKm - bestCoveredKm)

  // Advance current stop index only once past the start of the segment
  const anchorStop =
    bestT >= 0.95 ? validStops[bestSegmentIdx + 1] : validStops[bestSegmentIdx]

  return {
    nearestSortedIndex: anchorStop?.sortedIndex ?? validStops[0]!.sortedIndex,
    progressPct,
    remainingKm,
  }
}
