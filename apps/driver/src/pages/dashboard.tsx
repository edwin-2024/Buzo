import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { AnimatePresence } from "motion/react"
import { AlertTriangle, X } from "lucide-react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { api } from "@/lib/axios"
import { computeBearingDeg, computeRouteDistances, getSortedStops, getValidStops } from "@/lib/geo"
import {
  loadBoardedStorage,
  loadSavedActiveTripId,
  pruneBoardedStorage,
  saveActiveTripId,
  saveBoardedStorage,
} from "@/lib/manifest"
import { useAuthStore } from "@/stores/auth.store"
import { useCockpitStore } from "@/stores/cockpit.store"
import { useWakeLock } from "@/hooks/use-wake-lock"
import { useDriverSocket } from "@/hooks/use-driver-socket"
import { useTelemetryEngine } from "@/hooks/use-telemetry-engine"
import { CockpitHeader } from "@/components/cockpit/cockpit-header"
import { ActiveCockpitHud } from "@/components/cockpit/active-cockpit-hud"
import { ManifestDrawer } from "@/components/cockpit/manifest-drawer"
import { ConcludeTripModal } from "@/components/cockpit/conclude-trip-modal"
import { TripRoster } from "@/components/roster/trip-roster"
import type { CockpitTab, TripItem, TripStatusPatch } from "@/types/driver"

const EMPTY_BOARDED_MAP: Record<string, boolean> = {}

function LiveAnnouncer() {
  const announcement = useCockpitStore((s) => s.announcement)
  const seq = useCockpitStore((s) => s.announcementSeq)

  return (
    <div
      key={seq}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    >
      {announcement}
    </div>
  )
}

function getInitialTripTelemetry(trip: TripItem, speedKmh: number, isSimulator: boolean) {
  const sorted = getSortedStops(trip)
  const valid = getValidStops(sorted)
  const distances = computeRouteDistances(valid)

  if (!valid[0]) {
    return { initialPos: null, initialRemainingKm: null }
  }

  const next = valid[1]
  return {
    initialPos: {
      lat: valid[0].lat,
      lng: valid[0].lng,
      heading: next ? computeBearingDeg(valid[0].lat, valid[0].lng, next.lat, next.lng) : 0,
      speed: isSimulator ? speedKmh : 0,
      updatedAt: Date.now(),
    },
    initialRemainingKm: distances.totalRouteKm > 0 ? distances.totalRouteKm : null,
  }
}

export function DashboardPage() {
  const userName = useAuthStore((s) => s.user?.name)
  const token = useAuthStore((s) => s.token)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [activeTrip, setActiveTrip] = useState<TripItem | null>(null)
  const [cockpitTab, setCockpitTab] = useState<CockpitTab>("navigation")
  const [mapFitCount, setMapFitCount] = useState(0)
  const [gpsRetryNonce, setGpsRetryNonce] = useState(0)

  const [manifestDrawerTrip, setManifestDrawerTrip] = useState<TripItem | null>(null)
  const [concludeModalTrip, setConcludeModalTrip] = useState<TripItem | null>(null)
  const [isConcluding, setIsConcluding] = useState(false)
  const [actionAlert, setActionAlert] = useState<string | null>(null)

  const [boardedByTrip, setBoardedByTrip] = useState<Record<string, Record<string, boolean>>>(
    loadBoardedStorage
  )
  const [manifestCounts, setManifestCounts] = useState<Record<string, number>>({})

  const hasRestoredTripRef = useRef(false)
  const startAttemptIdRef = useRef(0)
  const queuedAlertTripIdRef = useRef<string | null>(null)
  const activeTripRef = useRef<TripItem | null>(activeTrip)
  useEffect(() => {
    activeTripRef.current = activeTrip
  }, [activeTrip])

  const {
    data: trips,
    isLoading,
    isError,
    error: tripsError,
    refetch: refetchTrips,
  } = useQuery<TripItem[]>({
    queryKey: ["my-trips"],
    queryFn: async () => {
      const { data } = await api.get("/trips/my-trips")
      return Array.isArray(data) ? data : []
    },
  })

  const tripsErrorMessage =
    (tripsError as { response?: { data?: { message?: string } }; message?: string } | null)
      ?.response?.data?.message ||
    (tripsError as { message?: string } | null)?.message ||
    undefined

  useWakeLock(Boolean(activeTrip))

  const handleStatusPatchFlushed = useCallback(
    (patch: TripStatusPatch, remainingStatusCount: number) => {
      queryClient.setQueryData<TripItem[]>(["my-trips"], (old) =>
        old ? old.map((t) => (t.id === patch.tripId ? { ...t, status: patch.status } : t)) : old
      )
      if (remainingStatusCount === 0 || queuedAlertTripIdRef.current === patch.tripId) {
        queuedAlertTripIdRef.current = null
        setActionAlert((prev) =>
          prev && prev.includes("queued to retry") ? null : prev
        )
      }
      useCockpitStore
        .getState()
        .announce(`Synced trip status update (${patch.status}).`)
    },
    [queryClient]
  )

  const handleStatusPatchDropped = useCallback(
    (patch: TripStatusPatch, statusCode: number, message?: string) => {
      const detail = message?.trim() || `HTTP ${statusCode}`
      const isMatchingQueuedTrip = queuedAlertTripIdRef.current === patch.tripId
      if (isMatchingQueuedTrip) {
        queuedAlertTripIdRef.current = null
      }
      setActionAlert((prev) => {
        if (isMatchingQueuedTrip) {
          return `Server permanently rejected trip status update (${patch.status}): ${detail}. Please update trip status manually or contact dispatch.`
        }
        if (!prev) {
          return `Server permanently rejected a queued trip status update (${patch.status}): ${detail}. Please update trip status manually or contact dispatch.`
        }
        return prev
      })
      useCockpitStore
        .getState()
        .announce(`Trip status update (${patch.status}) was permanently rejected by server (${detail}).`)
    },
    []
  )

  const socketApi = useDriverSocket({
    token,
    activeTrip,
    onStatusPatchFlushed: handleStatusPatchFlushed,
    onStatusPatchDropped: handleStatusPatchDropped,
  })

  const clearWatchersRef = useRef<() => void>(() => {})
  const resetSimProgressRef = useRef<(tripId: string | null) => void>(() => {})

  const concludeTrip = useCallback(
    async (trip: TripItem) => {
      startAttemptIdRef.current += 1
      activeTripRef.current = null
      setIsConcluding(true)
      clearWatchersRef.current()

      const store = useCockpitStore.getState()
      if (store.isOnBreak) {
        socketApi.emitBreak(trip.busId, trip.id, false)
      }
      if (store.activeDelay) {
        socketApi.emitDelay(trip.busId, trip.id, 0, "Trip completed")
      }

      resetSimProgressRef.current(null)
      saveActiveTripId(null)
      store.resetTripTelemetry(null, null)

      try {
        await api.patch(`/trips/${trip.id}`, { status: "COMPLETED" })
        queuedAlertTripIdRef.current = null
        setActionAlert(null)
        queryClient.setQueryData<TripItem[]>(["my-trips"], (old) =>
          old ? old.map((t) => (t.id === trip.id ? { ...t, status: "COMPLETED" } : t)) : old
        )
        store.announce(`Trip ${trip.route.name} completed and coach released.`)
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status
        if (status === 401 || !useAuthStore.getState().token) {
          return
        }
        socketApi.queueStatusPatch({ tripId: trip.id, status: "COMPLETED" })
        queuedAlertTripIdRef.current = trip.id
        setActionAlert(
          "Telemetry stopped, but server failed to mark trip completed. The status update is queued to retry automatically when connection recovers."
        )
        store.announce("Trip ended locally. Server status update queued for retry.")
      } finally {
        setActiveTrip(null)
        setConcludeModalTrip(null)
        setIsConcluding(false)
      }
    },
    [queryClient, socketApi]
  )

  const { clearWatchers, resetSimProgressForTrip } = useTelemetryEngine({
    activeTrip,
    socketApi,
    onTripComplete: concludeTrip,
    gpsRetryNonce,
  })

  useEffect(() => {
    clearWatchersRef.current = clearWatchers
    resetSimProgressRef.current = resetSimProgressForTrip
  }, [clearWatchers, resetSimProgressForTrip])

  // Persist boarding checkboxes to localStorage
  useEffect(() => {
    saveBoardedStorage(boardedByTrip)
  }, [boardedByTrip])

  // Prune stale boarding records for completed/cancelled trips once roster loads
  useEffect(() => {
    if (!trips) return
    const activeIds = new Set<string>(
      trips
        .filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED")
        .map((t) => t.id)
    )
    if (activeTripRef.current) {
      activeIds.add(activeTripRef.current.id)
    }
    setBoardedByTrip((prev) => pruneBoardedStorage(prev, activeIds))
  }, [trips])

  // Restore active trip after accidental tab refresh/kill
  useEffect(() => {
    if (hasRestoredTripRef.current || !trips) return
    hasRestoredTripRef.current = true

    const savedId = loadSavedActiveTripId()
    if (!savedId) return

    const match = trips.find(
      (t) => t.id === savedId && t.status !== "COMPLETED" && t.status !== "CANCELLED"
    )
    if (!match) {
      saveActiveTripId(null)
      return
    }

    const store = useCockpitStore.getState()
    const { initialPos, initialRemainingKm } = getInitialTripTelemetry(
      match,
      store.speedKmh,
      store.telemetryMode === "simulator"
    )
    resetSimProgressRef.current(match.id)
    store.resetTripTelemetry(initialPos, initialRemainingKm)
    setActiveTrip(match)
    setMapFitCount((c) => c + 1)
    store.announce(`Recovered active trip ${match.route.name}.`)
  }, [trips])

  const handleStartTrip = useCallback(
    (trip: TripItem) => {
      startAttemptIdRef.current += 1
      const attemptId = startAttemptIdRef.current

      clearWatchersRef.current()
      queuedAlertTripIdRef.current = null
      setActionAlert(null)

      const previousStatus = trip.status
      const nextActiveTrip: TripItem = { ...trip, status: "IN_PROGRESS" }
      const store = useCockpitStore.getState()
      const { initialPos, initialRemainingKm } = getInitialTripTelemetry(
        trip,
        store.speedKmh,
        store.telemetryMode === "simulator"
      )

      resetSimProgressRef.current(trip.id)
      store.resetTripTelemetry(initialPos, initialRemainingKm)
      setCockpitTab("navigation")
      saveActiveTripId(trip.id)
      activeTripRef.current = nextActiveTrip
      setActiveTrip(nextActiveTrip)
      setMapFitCount((c) => c + 1)
      store.announce(`Started trip ${trip.route.name}.`)

      api
        .patch(`/trips/${trip.id}`, { status: "IN_PROGRESS" })
        .then(() => {
          if (startAttemptIdRef.current !== attemptId) return
          queryClient.setQueryData<TripItem[]>(["my-trips"], (old) =>
            old ? old.map((t) => (t.id === trip.id ? { ...t, status: "IN_PROGRESS" } : t)) : old
          )
        })
        .catch((err: unknown) => {
          if (
            startAttemptIdRef.current !== attemptId ||
            activeTripRef.current?.id !== trip.id
          ) {
            return
          }

          const message =
            (err as { response?: { data?: { message?: string } }; message?: string })?.response
              ?.data?.message ||
            (err as { message?: string })?.message ||
            "Could not start trip on server."

          // Roll back active cockpit state on start failure
          clearWatchersRef.current()
          resetSimProgressRef.current(null)
          saveActiveTripId(null)
          useCockpitStore.getState().resetTripTelemetry(null, null)
          activeTripRef.current = null
          setActiveTrip(null)
          queuedAlertTripIdRef.current = null
          setActionAlert(
            `Failed to launch ${trip.route.name} (${previousStatus}): ${message}`
          )
          useCockpitStore
            .getState()
            .announce(`Failed to start trip ${trip.route.name}. Returned to standby.`)
        })
    },
    [queryClient]
  )

  const handleLogout = useCallback(() => {
    startAttemptIdRef.current += 1
    activeTripRef.current = null
    clearWatchersRef.current()
    resetSimProgressRef.current(null)
    saveActiveTripId(null)
    useCockpitStore.getState().resetTripTelemetry(null, null)
    logout()
    navigate("/login")
  }, [logout, navigate])

  const handleToggleBreak = useCallback(() => {
    const trip = activeTripRef.current
    if (!trip) return
    const store = useCockpitStore.getState()
    const nextState = !store.isOnBreak
    store.setIsOnBreak(nextState)

    if (nextState && store.livePosition && store.livePosition.speed !== 0) {
      store.setLivePosition({
        ...store.livePosition,
        speed: 0,
        updatedAt: Date.now(),
      })
    }

    socketApi.emitBreak(
      trip.busId,
      trip.id,
      nextState,
      nextState ? "Driver rest break" : undefined
    )
    store.announce(nextState ? "Rest break started." : "Resumed driving.")
  }, [socketApi])

  const handleReportDelay = useCallback(
    (minutes: number, reason: string) => {
      const trip = activeTripRef.current
      if (!trip) return
      const store = useCockpitStore.getState()

      if (minutes <= 0) {
        store.setActiveDelay(null)
        socketApi.emitDelay(trip.busId, trip.id, 0, "On time")
        store.announce("Delay cleared. Coach marked on time.")
        return
      }

      const cleanMinutes = Math.min(240, Math.max(1, Math.floor(minutes)))
      const cleanReason = reason.trim() || "Operational delay"
      store.setActiveDelay({ minutes: cleanMinutes, reason: cleanReason })
      socketApi.emitDelay(trip.busId, trip.id, cleanMinutes, cleanReason)
      store.announce(`Delay reported: plus ${cleanMinutes} minutes.`)
    },
    [socketApi]
  )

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

  const handleRequestFit = useCallback(() => setMapFitCount((c) => c + 1), [])
  const handleRetryGps = useCallback(() => setGpsRetryNonce((n) => n + 1), [])
  const handleOpenConclude = useCallback(() => {
    if (activeTripRef.current) {
      setConcludeModalTrip(activeTripRef.current)
    }
  }, [])
  const handleCloseConclude = useCallback(() => setConcludeModalTrip(null), [])
  const handleCloseManifestDrawer = useCallback(() => setManifestDrawerTrip(null), [])
  const handleRetryTrips = useCallback(() => {
    void refetchTrips()
  }, [refetchTrips])

  const activeTripBoardedMap = useMemo(
    () => (activeTrip ? boardedByTrip[activeTrip.id] ?? EMPTY_BOARDED_MAP : EMPTY_BOARDED_MAP),
    [activeTrip, boardedByTrip]
  )
  const drawerBoardedMap = useMemo(
    () =>
      manifestDrawerTrip
        ? boardedByTrip[manifestDrawerTrip.id] ?? EMPTY_BOARDED_MAP
        : EMPTY_BOARDED_MAP,
    [manifestDrawerTrip, boardedByTrip]
  )

  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col">
      <LiveAnnouncer />

      <CockpitHeader
        userName={userName}
        hasActiveTrip={Boolean(activeTrip)}
        onLogout={handleLogout}
      />

      <main
        className={`max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 flex-1 w-full space-y-6 ${
          activeTrip ? "pb-28 lg:pb-8" : "pb-8 safe-pb"
        }`}
      >
        {/* Global action/error alert banner rendered OUTSIDE activeTrip so start/conclude failures are always visible */}
        {actionAlert && (
          <div
            role="alert"
            className="p-3.5 sm:p-4 rounded-2xl bg-destructive/10 border border-destructive/35 text-destructive-ink text-xs sm:text-sm font-medium flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{actionAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                queuedAlertTripIdRef.current = null
                setActionAlert(null)
              }}
              aria-label="Dismiss alert"
              className="h-10 w-10 -m-1.5 flex items-center justify-center rounded-xl hover:bg-destructive/15 text-destructive-ink shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <AnimatePresence>
          {activeTrip && (
            <ActiveCockpitHud
              trip={activeTrip}
              cockpitTab={cockpitTab}
              onTabChange={setCockpitTab}
              boardedMap={activeTripBoardedMap}
              manifestTotal={manifestCounts[activeTrip.id]}
              mapFitCount={mapFitCount}
              onRequestFit={handleRequestFit}
              onToggleBreak={handleToggleBreak}
              onOpenConclude={handleOpenConclude}
              onReportDelay={handleReportDelay}
              onToggleBoarded={handleToggleBoarded}
              onManifestCountChange={handleManifestCountChange}
              onRetryGps={handleRetryGps}
            />
          )}
        </AnimatePresence>

        <TripRoster
          trips={trips}
          isLoading={isLoading}
          isError={isError}
          errorMessage={tripsErrorMessage}
          activeTripId={activeTrip?.id ?? null}
          headingAs={activeTrip ? "h2" : "h1"}
          onRetry={handleRetryTrips}
          onStartTrip={handleStartTrip}
          onOpenManifest={setManifestDrawerTrip}
        />
      </main>

      <ManifestDrawer
        trip={manifestDrawerTrip}
        boardedMap={drawerBoardedMap}
        onClose={handleCloseManifestDrawer}
        onToggleBoarded={handleToggleBoarded}
        onManifestCountChange={handleManifestCountChange}
      />

      <ConcludeTripModal
        trip={concludeModalTrip}
        isConcluding={isConcluding}
        onClose={handleCloseConclude}
        onConfirm={(trip) => void concludeTrip(trip)}
      />
    </div>
  )
}
