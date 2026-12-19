import { useCallback, useEffect, useRef } from "react"
import { io, type Socket } from "socket.io-client"
import { api } from "@/lib/axios"
import { getSocketUrl } from "@/lib/env"
import { useCockpitStore } from "@/stores/cockpit.store"
import type { LocationPayload, TripItem, TripStatusPatch } from "@/types/driver"

interface UseDriverSocketParams {
  token: string | null
  activeTrip: TripItem | null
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
 * and queues failed HTTP location/status patches for automatic flush on reconnect.
 */
export function useDriverSocket({ token, activeTrip }: UseDriverSocketParams): DriverSocketApi {
  const socketRef = useRef<Socket | null>(null)
  const activeTripRef = useRef<TripItem | null>(activeTrip)
  const pendingLocationsRef = useRef<Map<string, LocationPayload>>(new Map())
  const pendingStatusesRef = useRef<Map<string, TripStatusPatch>>(new Map())
  const isFlushingRef = useRef(false)
  const hadConnectedRef = useRef(false)

  useEffect(() => {
    activeTripRef.current = activeTrip
  }, [activeTrip])

  const updateQueuedCount = useCallback(() => {
    const total = pendingLocationsRef.current.size + pendingStatusesRef.current.size
    useCockpitStore.getState().setQueuedPatchCount(total)
  }, [])

  const flushPendingPatches = useCallback(async () => {
    if (isFlushingRef.current) return
    if (typeof navigator !== "undefined" && !navigator.onLine) return
    if (pendingLocationsRef.current.size === 0 && pendingStatusesRef.current.size === 0) return

    isFlushingRef.current = true
    try {
      const statusEntries = Array.from(pendingStatusesRef.current.entries())
      for (const [tripId, patch] of statusEntries) {
        try {
          await api.patch(`/trips/${patch.tripId}`, { status: patch.status })
          const latest = pendingStatusesRef.current.get(tripId)
          if (latest && latest.status === patch.status) {
            pendingStatusesRef.current.delete(tripId)
          }
        } catch {
          // Keep in queue for next reconnect flush
        }
      }

      const locEntries = Array.from(pendingLocationsRef.current.entries())
      for (const [busId, payload] of locEntries) {
        try {
          await api.patch(`/buses/${payload.busId}/location`, {
            latitude: payload.latitude,
            longitude: payload.longitude,
            heading: payload.heading,
            speed: payload.speed,
            forcePersist: payload.forcePersist,
          })
          const latest = pendingLocationsRef.current.get(busId)
          if (
            latest &&
            latest.latitude === payload.latitude &&
            latest.longitude === payload.longitude &&
            latest.speed === payload.speed
          ) {
            pendingLocationsRef.current.delete(busId)
          }
        } catch {
          // Keep latest location for next reconnect flush
        }
      }
    } finally {
      isFlushingRef.current = false
      updateQueuedCount()
    }
  }, [updateQueuedCount])

  const queueStatusPatch = useCallback(
    (patch: TripStatusPatch) => {
      pendingStatusesRef.current.set(patch.tripId, patch)
      updateQueuedCount()
    },
    [updateQueuedCount]
  )

  const emitLocation = useCallback(
    (payload: LocationPayload, shouldHttpFallback: boolean) => {
      const socket = socketRef.current
      const connected = Boolean(socket?.connected)

      if (connected && socket) {
        socket.emit("busLocationUpdate", payload)
      }

      if (shouldHttpFallback) {
        const online = typeof navigator === "undefined" ? true : navigator.onLine
        if (!online) {
          pendingLocationsRef.current.set(payload.busId, payload)
          updateQueuedCount()
          return
        }

        api
          .patch(`/buses/${payload.busId}/location`, {
            latitude: payload.latitude,
            longitude: payload.longitude,
            heading: payload.heading,
            speed: payload.speed,
            forcePersist: payload.forcePersist,
          })
          .then(() => {
            if (pendingLocationsRef.current.has(payload.busId)) {
              pendingLocationsRef.current.delete(payload.busId)
              updateQueuedCount()
            }
          })
          .catch(() => {
            pendingLocationsRef.current.set(payload.busId, payload)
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

  // Window online / offline tracking
  useEffect(() => {
    const store = useCockpitStore.getState()
    const handleOnline = () => {
      store.setIsOnline(true)
      store.announce("Network connection restored. Syncing telemetry updates.")
      void flushPendingPatches()
    }
    const handleOffline = () => {
      store.setIsOnline(false)
      store.announce("Network offline. Telemetry updates will queue until reconnected.")
    }

    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [flushPendingPatches])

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
  }, [token, activeTripId, flushPendingPatches])

  return {
    emitLocation,
    emitBreak,
    emitDelay,
    queueStatusPatch,
    flushPendingPatches,
  }
}
