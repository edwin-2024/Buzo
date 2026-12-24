import type { RouteStop } from "./routes"

export interface LatLng {
  lat: number
  lng: number
}

export interface ForwardStopResult {
  nextStop: RouteStop | null
  nextStopIndex: number
  distanceToNextStop: number
  segmentProgress: number
}

function toNumber(val: number | string | undefined): number {
  if (typeof val === "number") return val
  return parseFloat(val ?? "")
}

export function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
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

export function calculateBearing(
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
export function resolveForwardNextStop(
  busLocation: LatLng,
  busHeading: number | null,
  busSpeed: number,
  validStops: RouteStop[]
): ForwardStopResult {
  if (validStops.length === 0) {
    return {
      nextStop: null,
      nextStopIndex: -1,
      distanceToNextStop: 0,
      segmentProgress: 0,
    }
  }

  if (validStops.length === 1) {
    const lat = toNumber(validStops[0].stop?.latitude)
    const lng = toNumber(validStops[0].stop?.longitude)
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

  let bestSegIdx = 0
  let bestSegT = 0
  let bestSegPerpDist = Infinity

  for (let i = 0; i < validStops.length - 1; i++) {
    const latA = toNumber(validStops[i].stop?.latitude)
    const lngA = toNumber(validStops[i].stop?.longitude)
    const latB = toNumber(validStops[i + 1].stop?.latitude)
    const lngB = toNumber(validStops[i + 1].stop?.longitude)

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

  let closestIdx = 0
  let closestDist = Infinity
  for (let i = 0; i < validStops.length; i++) {
    const lat = toNumber(validStops[i].stop?.latitude)
    const lng = toNumber(validStops[i].stop?.longitude)
    const d = calculateDistance(busLocation.lat, busLocation.lng, lat, lng)
    if (d < closestDist) {
      closestDist = d
      closestIdx = i
    }
  }

  let nextStopIndex = bestSegIdx + 1
  let segmentProgress = bestSegT

  if (bestSegIdx === 0 && bestSegT <= 0.02 && closestDist < 0.15 && busSpeed <= 2) {
    nextStopIndex = 0
    segmentProgress = 0
  } else if (
    closestIdx < validStops.length - 1 &&
    closestIdx >= nextStopIndex
  ) {
    const latC = toNumber(validStops[closestIdx].stop?.latitude)
    const lngC = toNumber(validStops[closestIdx].stop?.longitude)
    const latNext = toNumber(validStops[closestIdx + 1].stop?.latitude)
    const lngNext = toNumber(validStops[closestIdx + 1].stop?.longitude)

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
  const nextLat = toNumber(nextStop.stop?.latitude)
  const nextLng = toNumber(nextStop.stop?.longitude)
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
