import { useCallback, useEffect, useRef } from "react"
import {
  computeBearingDeg,
  computeRouteDistances,
  getSortedStops,
  getValidStops,
  haversineKm,
  projectOntoRoute,
} from "@/lib/geo"
import { useCockpitStore } from "@/stores/cockpit.store"
import type { DriverSocketApi } from "@/hooks/use-driver-socket"
import type { TripItem } from "@/types/driver"

const GPS_HEADING_MIN_DISPLACEMENT_KM = 0.01 // 10 meters
const GPS_HEADING_MIN_SPEED_KMH = 3

interface UseTelemetryEngineParams {
  activeTrip: TripItem | null
  socketApi: DriverSocketApi
  onTripComplete: (trip: TripItem) => Promise<void>
  gpsRetryNonce: number
}

interface SimProgress {
  tripId: string
  validStopIndex: number
  segmentFraction: number
}

export function useTelemetryEngine({
  activeTrip,
  socketApi,
  onTripComplete,
  gpsRetryNonce,
}: UseTelemetryEngineParams): {
  clearWatchers: () => void
  resetSimProgressForTrip: (tripId: string | null) => void
} {
  const telemetryMode = useCockpitStore((s) => s.telemetryMode)
  const simulationRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const gpsWatchRef = useRef<number | null>(null)
  const simProgressRef = useRef<SimProgress | null>(null)
  const lastGpsCoordRef = useRef<{ lat: number; lng: number } | null>(null)
  const lastGpsHeadingRef = useRef<number>(0)
  const lastArrivedStopIdxRef = useRef<number>(-1)
  const onTripCompleteRef = useRef(onTripComplete)
  const socketApiRef = useRef(socketApi)

  useEffect(() => {
    onTripCompleteRef.current = onTripComplete
    socketApiRef.current = socketApi
  }, [onTripComplete, socketApi])

  const clearWatchers = useCallback(() => {
    if (simulationRef.current) {
      clearInterval(simulationRef.current)
      simulationRef.current = null
    }
    if (gpsWatchRef.current !== null && typeof navigator !== "undefined" && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(gpsWatchRef.current)
      gpsWatchRef.current = null
    }
  }, [])

  const resetSimProgressForTrip = useCallback((tripId: string | null) => {
    simProgressRef.current = tripId
      ? {
          tripId,
          validStopIndex: 0,
          segmentFraction: 0,
        }
      : null
    lastArrivedStopIdxRef.current = -1
    lastGpsCoordRef.current = null
    lastGpsHeadingRef.current = 0
  }, [])

  useEffect(() => {
    clearWatchers()

    if (!activeTrip) {
      return
    }

    const store = useCockpitStore.getState()
    const sortedStops = getSortedStops(activeTrip)
    const validStops = getValidStops(sortedStops)
    const distances = computeRouteDistances(validStops)

    if (telemetryMode === "simulator") {
      store.setGpsError(null)

      if (validStops.length < 2) {
        store.setSimulationWarning(
          "Route requires at least 2 stations with valid coordinates to run Route Simulator. Switch to Device GPS mode or verify stop coordinates."
        )
        return
      }

      store.setSimulationWarning(null)

      if (!simProgressRef.current || simProgressRef.current.tripId !== activeTrip.id) {
        simProgressRef.current = {
          tripId: activeTrip.id,
          validStopIndex: 0,
          segmentFraction: 0,
        }
        lastArrivedStopIdxRef.current = validStops[0]?.sortedIndex ?? 0
      }

      const emitFrame = (
        lat: number,
        lng: number,
        heading: number,
        speed: number,
        forcePersist: boolean,
        tickCount: number
      ) => {
        const s = useCockpitStore.getState()
        s.setLivePosition({
          lat,
          lng,
          heading,
          speed,
          updatedAt: Date.now(),
        })

        const shouldHttpFallback =
          forcePersist || (!s.isSocketConnected && tickCount % 20 === 0)
        socketApiRef.current.emitLocation(
          {
            busId: activeTrip.busId,
            latitude: lat,
            longitude: lng,
            heading,
            speed,
            forcePersist,
          },
          shouldHttpFallback
        )
      }

      // Emit initial frame immediately on mount/mode switch
      const initIdx = Math.min(simProgressRef.current.validStopIndex, validStops.length - 2)
      const initStopA = validStops[initIdx]!
      const initStopB = validStops[initIdx + 1]!
      const initFrac = simProgressRef.current.segmentFraction
      const initLat = initStopA.lat + (initStopB.lat - initStopA.lat) * initFrac
      const initLng = initStopA.lng + (initStopB.lng - initStopA.lng) * initFrac
      const initHeading = computeBearingDeg(
        initStopA.lat,
        initStopA.lng,
        initStopB.lat,
        initStopB.lng
      )
      const initCoveredKm =
        (distances.cumDistances[initIdx] ?? 0) + (distances.segDistances[initIdx] ?? 0) * initFrac
      const initRemainingKm = Math.max(0, distances.totalRouteKm - initCoveredKm)

      store.setCurrentStopIndex(initStopA.sortedIndex)
      store.setRemainingKm(initRemainingKm)
      emitFrame(
        initLat,
        initLng,
        initHeading,
        store.isOnBreak ? 0 : store.speedKmh,
        initFrac === 0,
        0
      )

      let tickCount = 0

      simulationRef.current = setInterval(() => {
        const progress = simProgressRef.current
        if (!progress) return

        const state = useCockpitStore.getState()
        // Do NOT emit a new livePosition object every 1s while on rest break
        if (state.isOnBreak) {
          if (state.livePosition && state.livePosition.speed !== 0) {
            state.setLivePosition({
              ...state.livePosition,
              speed: 0,
              updatedAt: Date.now(),
            })
          }
          return
        }

        const current = validStops[progress.validStopIndex]
        const next = validStops[progress.validStopIndex + 1]
        if (!current || !next) {
          void onTripCompleteRef.current(activeTrip)
          return
        }

        const heading = computeBearingDeg(current.lat, current.lng, next.lat, next.lng)
        tickCount += 1
        const currentSpeed = state.speedKmh
        const stepKm = currentSpeed / 3600
        const segKm = distances.segDistances[progress.validStopIndex] ?? 0

        if (segKm <= 0.0005) {
          progress.segmentFraction = 1
        } else {
          progress.segmentFraction += stepKm / segKm
        }

        let arrivedAtStop = false
        if (progress.segmentFraction >= 1) {
          progress.segmentFraction = 0
          progress.validStopIndex += 1
          arrivedAtStop = true

          const arrivedStop = validStops[progress.validStopIndex]
          if (arrivedStop) {
            state.setCurrentStopIndex(arrivedStop.sortedIndex)
            if (arrivedStop.sortedIndex !== lastArrivedStopIdxRef.current) {
              lastArrivedStopIdxRef.current = arrivedStop.sortedIndex
              state.announce(`Arrived at ${arrivedStop.name}.`)
            }
          }

          if (progress.validStopIndex >= validStops.length - 1) {
            const finalStop = validStops[validStops.length - 1]!
            state.setRouteProgressPct(100)
            state.setRemainingKm(0)
            emitFrame(finalStop.lat, finalStop.lng, heading, 0, true, tickCount)
            state.announce(`Reached terminal station ${finalStop.name}. Concluding trip.`)
            void onTripCompleteRef.current(activeTrip)
            return
          }
        }

        const segStart = validStops[progress.validStopIndex]!
        const segEnd = validStops[progress.validStopIndex + 1]!
        const frac = progress.segmentFraction
        const currentLat = segStart.lat + (segEnd.lat - segStart.lat) * frac
        const currentLng = segStart.lng + (segEnd.lng - segStart.lng) * frac
        const activeHeading = computeBearingDeg(
          segStart.lat,
          segStart.lng,
          segEnd.lat,
          segEnd.lng
        )

        const coveredKm =
          (distances.cumDistances[progress.validStopIndex] ?? 0) +
          (distances.segDistances[progress.validStopIndex] ?? 0) * frac
        const pct =
          distances.totalRouteKm > 0
            ? Math.min(99, Math.round((coveredKm / distances.totalRouteKm) * 100))
            : Math.round((progress.validStopIndex / (validStops.length - 1)) * 100)

        state.setRouteProgressPct(pct)
        state.setRemainingKm(Math.max(0, distances.totalRouteKm - coveredKm))
        emitFrame(currentLat, currentLng, activeHeading, currentSpeed, arrivedAtStop, tickCount)
      }, 1000)

      return clearWatchers
    }

    // Device GPS Mode
    store.setSimulationWarning(null)
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      store.setGpsError("Device geolocation is not supported in this browser.")
      return
    }

    let lastHttpPersistAt = 0

    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const state = useCockpitStore.getState()
        state.setGpsError(null)

        // Do not churn livePosition or transmit movement while on rest break
        if (state.isOnBreak) {
          if (state.livePosition && state.livePosition.speed !== 0) {
            state.setLivePosition({
              ...state.livePosition,
              speed: 0,
              updatedAt: Date.now(),
            })
          }
          return
        }

        const {
          latitude,
          longitude,
          heading: rawHeading,
          speed: rawSpeedMs,
          accuracy,
        } = position.coords

        const speedKmh =
          typeof rawSpeedMs === "number" && Number.isFinite(rawSpeedMs)
            ? Math.max(0, Math.round(rawSpeedMs * 3.6))
            : 0

        const prevCoord = lastGpsCoordRef.current
        const displacementKm = prevCoord
          ? haversineKm(prevCoord.lat, prevCoord.lng, latitude, longitude)
          : Number.POSITIVE_INFINITY

        // Gate heading updates on displacement >= 10m OR speed >= 3 km/h to prevent spin drift
        let nextHeading = lastGpsHeadingRef.current
        const movedEnough =
          prevCoord !== null &&
          (displacementKm >= GPS_HEADING_MIN_DISPLACEMENT_KM ||
            speedKmh >= GPS_HEADING_MIN_SPEED_KMH)

        if (movedEnough) {
          if (typeof rawHeading === "number" && Number.isFinite(rawHeading) && rawHeading >= 0) {
            nextHeading = rawHeading
          } else if (prevCoord && displacementKm >= GPS_HEADING_MIN_DISPLACEMENT_KM) {
            nextHeading = computeBearingDeg(prevCoord.lat, prevCoord.lng, latitude, longitude)
          }
          lastGpsHeadingRef.current = nextHeading
          lastGpsCoordRef.current = { lat: latitude, lng: longitude }
        } else if (prevCoord === null) {
          if (typeof rawHeading === "number" && Number.isFinite(rawHeading) && rawHeading >= 0) {
            nextHeading = rawHeading
            lastGpsHeadingRef.current = nextHeading
          }
          lastGpsCoordRef.current = { lat: latitude, lng: longitude }
        }

        state.setLivePosition({
          lat: latitude,
          lng: longitude,
          heading: nextHeading,
          speed: speedKmh,
          accuracy: typeof accuracy === "number" ? Math.round(accuracy) : undefined,
          updatedAt: Date.now(),
        })

        if (validStops.length > 0) {
          const projection = projectOntoRoute(latitude, longitude, validStops, distances)
          state.setRouteProgressPct(projection.progressPct)
          state.setRemainingKm(projection.remainingKm)

          if (projection.nearestSortedIndex !== state.currentStopIndex) {
            state.setCurrentStopIndex(projection.nearestSortedIndex)
            const stopObj = sortedStops[projection.nearestSortedIndex]?.stop
            if (stopObj && projection.nearestSortedIndex !== lastArrivedStopIdxRef.current) {
              lastArrivedStopIdxRef.current = projection.nearestSortedIndex
              state.announce(`Passing ${stopObj.name}.`)
            }
          }
        }

        const now = Date.now()
        const isFirstFix = lastHttpPersistAt === 0
        const shouldHttpFallback =
          isFirstFix || (!state.isSocketConnected && now - lastHttpPersistAt >= 15000)

        if (shouldHttpFallback) {
          lastHttpPersistAt = now
        }

        socketApiRef.current.emitLocation(
          {
            busId: activeTrip.busId,
            latitude,
            longitude,
            heading: nextHeading,
            speed: speedKmh,
            forcePersist: isFirstFix,
          },
          shouldHttpFallback
        )
      },
      (err) => {
        const state = useCockpitStore.getState()
        if (err.code === err.PERMISSION_DENIED) {
          state.setGpsError(
            "Location permission denied. Grant GPS access in browser settings or switch to Route Simulator."
          )
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          state.setGpsError("GPS signal unavailable. Move to an open area or switch to Route Simulator.")
        } else {
          state.setGpsError("GPS fix timed out. Retrying or switch to Route Simulator.")
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    )

    return clearWatchers
  }, [activeTrip, telemetryMode, gpsRetryNonce, clearWatchers])

  return { clearWatchers, resetSimProgressForTrip }
}
