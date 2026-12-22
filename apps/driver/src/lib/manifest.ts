import type { ManifestData, ManifestPassenger } from "@/types/driver"

export const BOARDED_STORAGE_KEY = "buzo-driver-boarded-v1"
export const ACTIVE_TRIP_STORAGE_KEY = "buzo-driver-active-trip-id-v1"

export function normalizeManifestResponse(raw: unknown, fallbackTripId: string): ManifestData {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const listSource = Array.isArray(obj.passengers) ? obj.passengers : []

  const passengers: ManifestPassenger[] = listSource
    .map((entry, idx) => {
      const item = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {}
      const seatNum = Number(item.seatNumber ?? 0)
      const passengerEmail =
        typeof item.passengerEmail === "string" && item.passengerEmail.trim()
          ? item.passengerEmail
          : undefined

      return {
        bookingId:
          typeof item.bookingId === "string" && item.bookingId
            ? item.bookingId
            : `seat-${seatNum}-${idx}`,
        seatNumber: Number.isFinite(seatNum) ? seatNum : 0,
        passengerName:
          typeof item.passengerName === "string" && item.passengerName.trim()
            ? item.passengerName
            : "Passenger",
        passengerEmail,
        paymentStatus:
          typeof item.paymentStatus === "string" && item.paymentStatus.trim()
            ? item.paymentStatus.toUpperCase()
            : "PENDING",
      }
    })
    .sort((a, b) => a.seatNumber - b.seatNumber)

  return {
    tripId: typeof obj.tripId === "string" && obj.tripId ? obj.tripId : fallbackTripId,
    routeName: typeof obj.routeName === "string" ? obj.routeName : undefined,
    busNumber: typeof obj.busNumber === "string" ? obj.busNumber : undefined,
    capacity: typeof obj.capacity === "number" ? obj.capacity : undefined,
    passengers,
  }
}

export function loadBoardedStorage(): Record<string, Record<string, boolean>> {
  try {
    const raw = localStorage.getItem(BOARDED_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return parsed as Record<string, Record<string, boolean>>
  } catch {
    return {}
  }
}

export function saveBoardedStorage(data: Record<string, Record<string, boolean>>): void {
  try {
    localStorage.setItem(BOARDED_STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Ignore storage quota / private mode errors
  }
}

/**
 * Drops boarding checklists belonging to completed, cancelled, or no-longer-assigned trips
 * so localStorage does not accumulate stale entries over time.
 */
export function pruneBoardedStorage(
  current: Record<string, Record<string, boolean>>,
  activeTripIds: ReadonlySet<string>
): Record<string, Record<string, boolean>> {
  let changed = false
  const next: Record<string, Record<string, boolean>> = {}

  for (const [tripId, map] of Object.entries(current)) {
    if (activeTripIds.has(tripId)) {
      next[tripId] = map
    } else {
      changed = true
    }
  }

  return changed ? next : current
}

export function loadSavedActiveTripId(): string | null {
  try {
    const value = localStorage.getItem(ACTIVE_TRIP_STORAGE_KEY)
    return value && value.trim() ? value : null
  } catch {
    return null
  }
}

export function saveActiveTripId(tripId: string | null): void {
  try {
    if (tripId) {
      localStorage.setItem(ACTIVE_TRIP_STORAGE_KEY, tripId)
    } else {
      localStorage.removeItem(ACTIVE_TRIP_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors
  }
}
