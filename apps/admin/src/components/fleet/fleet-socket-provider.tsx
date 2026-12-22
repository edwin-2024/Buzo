import { useEffect, type ReactNode } from "react"
import { io } from "socket.io-client"

import { getSocketUrl } from "@/lib/env"
import { useAuthStore } from "@/stores/auth.store"
import { useFleetStore } from "@/stores/fleet.store"

interface BusLocationUpdateEvent {
  busId?: string
  location?: { lat?: number; lng?: number }
  latitude?: number
  longitude?: number
  speed?: number
  heading?: number
  bus?: { number?: string }
  lastUpdated?: string | Date
  updatedAt?: string | Date
}

interface BusDelaySocketEvent {
  busId?: string
  tripId?: string
  delayMinutes?: number
  reason?: string
  timestamp?: string
}

interface BusBreakSocketEvent {
  busId?: string
  tripId?: string
  onBreak?: boolean
  reason?: string
  timestamp?: string
}

function normalizeTimestamp(value?: string | Date): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === "string" && value.length > 0) return value
  return new Date().toISOString()
}

function normalizeLocationEvent(data: BusLocationUpdateEvent) {
  if (!data?.busId) return null
  const rawLat = data.location?.lat ?? data.latitude
  const rawLng = data.location?.lng ?? data.longitude
  const latitude = Number(rawLat)
  const longitude = Number(rawLng)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null

  return {
    busId: data.busId,
    latitude,
    longitude,
    speed: Number.isFinite(Number(data.speed)) ? Number(data.speed) : 0,
    heading: Number.isFinite(Number(data.heading)) ? Number(data.heading) : 0,
    bus: data.bus,
    lastUpdated: normalizeTimestamp(data.lastUpdated ?? data.updatedAt),
  }
}

export function FleetSocketProvider({ children }: { children: ReactNode }) {
  const token = useAuthStore((state) => state.token)

  useEffect(() => {
    const store = useFleetStore.getState()
    if (!token) {
      store.reset()
      return
    }

    const socket = io(getSocketUrl(), {
      auth: { token },
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    })

    const onConnect = () => {
      useFleetStore.getState().setConnected(true)
      socket.emit("fleet:join")
    }

    const onDisconnect = () => {
      useFleetStore.getState().setConnected(false)
    }

    const onLocation = (data: BusLocationUpdateEvent) => {
      const normalized = normalizeLocationEvent(data)
      if (normalized) {
        useFleetStore.getState().upsertLocation(normalized)
      }
    }

    const onDelay = (data: BusDelaySocketEvent) => {
      if (!data?.busId || typeof data.delayMinutes !== "number") return
      useFleetStore.getState().setDelayAlert({
        busId: data.busId,
        tripId: data.tripId,
        delayMinutes: data.delayMinutes,
        reason: data.reason,
        timestamp: data.timestamp,
      })
    }

    const onBreak = (data: BusBreakSocketEvent) => {
      if (!data?.busId || typeof data.onBreak !== "boolean") return
      useFleetStore.getState().setBreakAlert({
        busId: data.busId,
        tripId: data.tripId,
        onBreak: data.onBreak,
        reason: data.reason,
        timestamp: data.timestamp,
      })
    }

    socket.on("connect", onConnect)
    socket.on("disconnect", onDisconnect)
    socket.on("connect_error", onDisconnect)
    socket.on("bus-location-update", onLocation)
    socket.on("bus:location", onLocation)
    socket.on("bus:delay", onDelay)
    socket.on("bus:break", onBreak)

    if (socket.connected) onConnect()

    return () => {
      socket.off("connect", onConnect)
      socket.off("disconnect", onDisconnect)
      socket.off("connect_error", onDisconnect)
      socket.off("bus-location-update", onLocation)
      socket.off("bus:location", onLocation)
      socket.off("bus:delay", onDelay)
      socket.off("bus:break", onBreak)
      socket.emit("fleet:leave")
      socket.disconnect()
      useFleetStore.getState().setConnected(false)
    }
  }, [token])

  return <>{children}</>
}
