import { useCallback, useEffect, useRef } from "react"
import { io, type Socket } from "socket.io-client"
import { api } from "@/lib/axios"
import { getSocketUrl } from "@/lib/env"
import { PENDING_STATUSES_STORAGE_KEY } from "@/lib/storage-keys"
import { useAuthStore } from "@/stores/auth.store"
import { useCockpitStore } from "@/stores/cockpit.store"
import type { LocationPayload, TripItem, TripStatusPatch } from "@/types/driver"

const STATUS_RETRY_BASE_MS = 2000
const STATUS_RETRY_MAX_MS = 30000

function getHttpStatus(err: unknown): number | undefined {
  const status = (err as { response?: { status?: number } })?.response?.status
  return typeof status === "number" ? status : undefined
}

function getPermanentClientErrorStatus(err: unknown): number | null {
  const status = getHttpStatus(err)
  if (
    status !== undefined &&
    status >= 400 &&
    status < 500 &&
    status !== 401 &&
    status !== 408 &&
    status !== 429
  ) {
    return status
  }
  return null
}

function isSameLocationPayload(a: LocationPayload, b: LocationPayload): boolean {
  return (
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    a.heading === b.heading &&
    a.speed === b.speed &&
    Boolean(a.forcePersist) === Boolean(b.forcePersist)
  )
}

function loadPendingStatuses(): Map<string, TripStatusPatch> {
  const map = new Map<string, TripStatusPatch>()
  try {
    const raw = localStorage.getItem(PENDING_STATUSES_STORAGE_KEY)
    if (!raw) return map
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return map
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
      const candidate = entry as Record<string, unknown>
      if (
        typeof candidate.tripId === "string" &&
        candidate.tripId.length > 0 &&
        typeof candidate.status === "string" &&
        candidate.status.length > 0
      ) {
        map.set(candidate.tripId, {
          tripId: candidate.tripId,
          status: candidate.status,
        })
      }
    }
  } catch {
    // Ignore malformed JSON or unavailable storage
  }
  return map
}

function savePendingStatuses(map: Map<string, TripStatusPatch>): void {
  if (!useAuthStore.getState().token) return
  try {
    if (map.size === 0) {
      localStorage.removeItem(PENDING_STATUSES_STORAGE_KEY)
    } else {
      localStorage.setItem(
        PENDING_STATUSES_STORAGE_KEY,
        JSON.stringify(Array.from(map.values()))
      )
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

interface UseDriverSocketParams {
  token: string | null
  activeTrip: TripItem | null
  onStatusPatchFlushed?: (patch: TripStatusPatch, remainingStatusCount: number) => void
  onStatusPatchDropped?: (patch: TripStatusPatch, statusCode: number, message?: string) => void
}

export interface DriverSocketApi {
  emitLocation: (payload: LocationPayload, shouldHttpFallback: boolean) => void
  emitBreak: (busId: string, tripId: string, onBreak: boolean, reason?: string) => void
  emitDelay: (busId: string, tripId: string, delayMinutes: number, reason: string) => void
  queueStatusPatch: (patch: TripStatusPatch) => void
  flushPendingPatches: () => Promise<void>
}

/**
 * Manages the Socket.IO connection lifecycle only while an active trip is running.
 * Tracks browser online/offline state, replays active break/delay events on reconnect,
 * persists failed HTTP status patches across reloads, and flushes queued updates
 * independently of the active trip or socket lifecycle.
 */
export function useDriverSocket({
  token,
  activeTrip,
  onStatusPatchFlushed,
  onStatusPatchDropped,
}: UseDriverSocketParams): DriverSocketApi {
  const socketRef = useRef<Socket | null>(null)
  const activeTripRef = useRef<TripItem | null>(activeTrip)
  const tokenRef = useRef<string | null>(token)
  const onStatusPatchFlushedRef = useRef(onStatusPatchFlushed)
  const onStatusPatchDroppedRef = useRef(onStatusPatchDropped)
  const pendingLocationsRef = useRef<Map<string, LocationPayload>>(new Map())
  const pendingStatusesRef = useRef<Map<string, TripStatusPatch>>(new Map())
  const isFlushingRef = useRef(false)
  const hadConnectedRef = useRef(false)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryAttemptRef = useRef(0)
  const isMountedRef = useRef(true)
  const flushPendingPatchesRef = useRef<() => Promise<void>>(async () => {})

  useEffect(() => {
    activeTripRef.current = activeTrip
  }, [activeTrip])

  useEffect(() => {
    onStatusPatchFlushedRef.current = onStatusPatchFlushed
  }, [onStatusPatchFlushed])

  useEffect(() => {
    onStatusPatchDroppedRef.current = onStatusPatchDropped
  }, [onStatusPatchDropped])

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      clearRetryTimer()
    }
  }, [clearRetryTimer])

  const updateQueuedCount = useCallback(() => {
    const total = pendingLocationsRef.current.size + pendingStatusesRef.current.size
    useCockpitStore.getState().setQueuedPatchCount(total)
  }, [])

  const scheduleStatusRetry = useCallback(() => {
    if (!isMountedRef.current) return
    if (retryTimerRef.current !== null) return
    if (pendingStatusesRef.current.size === 0) return
    if (!tokenRef.current || !useAuthStore.getState().token) return
    if (typeof navigator !== "undefined" && !navigator.onLine) return

    const delay = Math.min(
      STATUS_RETRY_MAX_MS,
      STATUS_RETRY_BASE_MS * 2 ** retryAttemptRef.current
    )
    retryAttemptRef.current += 1
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      void flushPendingPatchesRef.current()
    }, delay)
  }, [])

  const flushPendingPatches = useCallback(async () => {
    if (isFlushingRef.current) return
    if (typeof navigator !== "undefined" && !navigator.onLine) return
    if (!tokenRef.current || !useAuthStore.getState().token) return
    if (pendingLocationsRef.current.size === 0 && pendingStatusesRef.current.size === 0) return

    isFlushingRef.current = true
    let authInvalidated = false
    try {
      const statusEntries = Array.from(pendingStatusesRef.current.entries())
      for (const [tripId, patch] of statusEntries) {
        if (!tokenRef.current || !useAuthStore.getState().token) {
          authInvalidated = true
          return
        }
        try {
          await api.patch(`/trips/${patch.tripId}`, { status: patch.status })
          if (!useAuthStore.getState().token) {
            authInvalidated = true
            return
          }
          const latest = pendingStatusesRef.current.get(tripId)
          if (latest === patch || (latest && latest.status === patch.status)) {
            pendingStatusesRef.current.delete(tripId)
            savePendingStatuses(pendingStatusesRef.current)
            if (isMountedRef.current) {
              onStatusPatchFlushedRef.current?.(patch, pendingStatusesRef.current.size)
            }
          }
        } catch (err) {
          if (!useAuthStore.getState().token || getHttpStatus(err) === 401) {
            authInvalidated = true
            return
          }
          const permanentStatus = getPermanentClientErrorStatus(err)
          if (permanentStatus !== null) {
            const latest = pendingStatusesRef.current.get(tripId)
            if (latest === patch || (latest && latest.status === patch.status)) {
              pendingStatusesRef.current.delete(tripId)
              savePendingStatuses(pendingStatusesRef.current)
              if (isMountedRef.current) {
                const message = (
                  err as { response?: { data?: { message?: string } } }
                )?.response?.data?.message
                onStatusPatchDroppedRef.current?.(patch, permanentStatus, message)
              }
            }
          }
          // Transient failures stay in queue for next reconnect/backoff flush
        }
      }

      const locEntries = Array.from(pendingLocationsRef.current.entries())
      for (const [busId, payload] of locEntries) {
        if (!tokenRef.current || !useAuthStore.getState().token) {
          authInvalidated = true
          return
        }
        try {
          await api.patch(`/buses/${payload.busId}/location`, {
            latitude: payload.latitude,
            longitude: payload.longitude,
            heading: payload.heading,
            speed: payload.speed,
            forcePersist: Boolean(payload.forcePersist),
          })
          if (!useAuthStore.getState().token) {
            authInvalidated = true
            return
          }
          const latest = pendingLocationsRef.current.get(busId)
          if (latest && isSameLocationPayload(latest, payload)) {
            pendingLocationsRef.current.delete(busId)
          }
        } catch (err) {
          if (!useAuthStore.getState().token || getHttpStatus(err) === 401) {
            authInvalidated = true
            return
          }
          if (getPermanentClientErrorStatus(err) !== null) {
            const latest = pendingLocationsRef.current.get(busId)
            if (latest && isSameLocationPayload(latest, payload)) {
              pendingLocationsRef.current.delete(busId)
            }
          }
          // Keep latest location for next reconnect flush on transient failures
        }
      }
    } finally {
      isFlushingRef.current = false
      if (authInvalidated || !useAuthStore.getState().token) {
        retryAttemptRef.current = 0
        clearRetryTimer()
      } else {
        updateQueuedCount()
        if (pendingStatusesRef.current.size === 0) {
          retryAttemptRef.current = 0
          clearRetryTimer()
        } else {
          scheduleStatusRetry()
        }
      }
    }
  }, [updateQueuedCount, clearRetryTimer, scheduleStatusRetry])

  useEffect(() => {
    flushPendingPatchesRef.current = flushPendingPatches
  }, [flushPendingPatches])

  const queueStatusPatch = useCallback(
    (patch: TripStatusPatch) => {
      if (!useAuthStore.getState().token) return
      pendingStatusesRef.current.set(patch.tripId, patch)
      savePendingStatuses(pendingStatusesRef.current)
      updateQueuedCount()
      retryAttemptRef.current = 0
      clearRetryTimer()
      scheduleStatusRetry()
    },
    [updateQueuedCount, clearRetryTimer, scheduleStatusRetry]
  )

  const emitLocation = useCallback(
    (payload: LocationPayload, shouldHttpFallback: boolean) => {
      const socket = socketRef.current
      const connected = Boolean(socket?.connected)

      if (connected && socket) {
        socket.emit("busLocationUpdate", payload)
        if (pendingLocationsRef.current.delete(payload.busId)) {
          updateQueuedCount()
        }
        return
      }

      if (shouldHttpFallback) {
        const online = typeof navigator === "undefined" ? true : navigator.onLine
        const existing = pendingLocationsRef.current.get(payload.busId)
        const nextPayload: LocationPayload = {
          ...payload,
          forcePersist: Boolean(payload.forcePersist || existing?.forcePersist),
        }

        if (!online) {
          pendingLocationsRef.current.set(payload.busId, nextPayload)
          updateQueuedCount()
          return
        }

        api
          .patch(`/buses/${payload.busId}/location`, {
            latitude: nextPayload.latitude,
            longitude: nextPayload.longitude,
            heading: nextPayload.heading,
            speed: nextPayload.speed,
            forcePersist: nextPayload.forcePersist,
          })
          .then(() => {
            if (existing && pendingLocationsRef.current.get(payload.busId) === existing) {
              pendingLocationsRef.current.delete(payload.busId)
              updateQueuedCount()
            }
          })
          .catch((err: unknown) => {
            if (!useAuthStore.getState().token || getHttpStatus(err) === 401) {
              return
            }
            if (getPermanentClientErrorStatus(err) !== null) {
              return
            }
            if (socketRef.current?.connected) {
              return
            }
            const current = pendingLocationsRef.current.get(payload.busId)
            if (current && current !== existing) {
              if (nextPayload.forcePersist && !current.forcePersist) {
                pendingLocationsRef.current.set(payload.busId, {
                  ...current,
                  forcePersist: true,
                })
                updateQueuedCount()
              }
              return
            }
            pendingLocationsRef.current.set(payload.busId, nextPayload)
            updateQueuedCount()
          })
      }
    },
    [updateQueuedCount]
  )

  const emitBreak = useCallback(
    (busId: string, tripId: string, onBreak: boolean, reason?: string) => {
      const socket = socketRef.current
      if (socket?.connected) {
        socket.emit("bus:break", {
          busId,
          tripId,
          onBreak,
          reason,
        })
      }
    },
    []
  )

  const emitDelay = useCallback(
    (busId: string, tripId: string, delayMinutes: number, reason: string) => {
      const socket = socketRef.current
      if (socket?.connected) {
        socket.emit("bus:delay", {
          busId,
          tripId,
          delayMinutes,
          reason,
        })
      }
    },
    []
  )

  // Hydrate persisted status patches, track online/offline state, and flush independently of activeTrip
  useEffect(() => {
    const persisted = loadPendingStatuses()
    for (const [tripId, patch] of persisted.entries()) {
      if (!pendingStatusesRef.current.has(tripId)) {
        pendingStatusesRef.current.set(tripId, patch)
      }
    }
    updateQueuedCount()

    if (pendingStatusesRef.current.size > 0 && tokenRef.current && useAuthStore.getState().token) {
      retryAttemptRef.current = 0
      clearRetryTimer()
      void flushPendingPatches()
    }

    const store = useCockpitStore.getState()
    const handleOnline = () => {
      store.setIsOnline(true)
      store.announce("Network connection restored. Syncing telemetry updates.")
      retryAttemptRef.current = 0
      clearRetryTimer()
      void flushPendingPatches()
    }
    const handleOffline = () => {
      store.setIsOnline(false)
      clearRetryTimer()
      store.announce("Network offline. Telemetry updates will queue until reconnected.")
    }

    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
      clearRetryTimer()
    }
  }, [clearRetryTimer, flushPendingPatches, updateQueuedCount])

  // Flush queued patches whenever auth token becomes available; pause retries if logged out
  useEffect(() => {
    tokenRef.current = token
    if (!token) {
      clearRetryTimer()
      retryAttemptRef.current = 0
      return
    }
    if (pendingStatusesRef.current.size > 0) {
      retryAttemptRef.current = 0
      clearRetryTimer()
      void flushPendingPatches()
    }
  }, [token, clearRetryTimer, flushPendingPatches])

  // Socket.IO connection only when authenticated AND an active trip is running
  const activeTripId = activeTrip?.id ?? null
  useEffect(() => {
    if (!token || !activeTripId) {
      useCockpitStore.getState().setSocketConnected(false)
      hadConnectedRef.current = false
      return
    }

    const socket = io(getSocketUrl(), {
      auth: { token },
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    })
    socketRef.current = socket

    const replayActiveState = () => {
      const trip = activeTripRef.current
      if (!trip) return
      const state = useCockpitStore.getState()

      if (state.isOnBreak) {
        socket.emit("bus:break", {
          busId: trip.busId,
          tripId: trip.id,
          onBreak: true,
          reason: "Driver rest break",
        })
      }
      if (state.activeDelay) {
        socket.emit("bus:delay", {
          busId: trip.busId,
          tripId: trip.id,
          delayMinutes: state.activeDelay.minutes,
          reason: state.activeDelay.reason,
        })
      }
    }

    const onConnect = () => {
      const store = useCockpitStore.getState()
      store.setSocketConnected(true)
      if (hadConnectedRef.current) {
        store.announce("Telemetry socket reconnected.")
      }
      hadConnectedRef.current = true
      replayActiveState()
      retryAttemptRef.current = 0
      clearRetryTimer()
      void flushPendingPatches()
    }

    const onDisconnect = () => {
      useCockpitStore.getState().setSocketConnected(false)
    }

    const onConnectError = () => {
      useCockpitStore.getState().setSocketConnected(false)
    }

    socket.on("connect", onConnect)
    socket.on("disconnect", onDisconnect)
    socket.on("connect_error", onConnectError)

    useCockpitStore.getState().setSocketConnected(socket.connected)

    return () => {
      socket.off("connect", onConnect)
      socket.off("disconnect", onDisconnect)
      socket.off("connect_error", onConnectError)
      socket.disconnect()
      socketRef.current = null
      useCockpitStore.getState().setSocketConnected(false)
    }
  }, [token, activeTripId, clearRetryTimer, flushPendingPatches])

  return {
    emitLocation,
    emitBreak,
    emitDelay,
    queueStatusPatch,
    flushPendingPatches,
  }
}
