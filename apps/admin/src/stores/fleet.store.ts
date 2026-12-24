import { create } from "zustand"

export interface LiveBusLocation {
  busId: string
  latitude: number
  longitude: number
  speed: number
  heading: number
  lastUpdated: string
  bus?: {
    number?: string
  }
}

export interface DelayAlert {
  id: string
  busId: string
  tripId?: string
  delayMinutes: number
  reason?: string
  timestamp: string
}

export interface BreakAlert {
  id: string
  busId: string
  tripId?: string
  onBreak: boolean
  reason?: string
  timestamp: string
}

interface FleetState {
  isConnected: boolean
  liveLocations: Record<string, LiveBusLocation>
  delayAlerts: Record<string, DelayAlert>
  breakAlerts: Record<string, BreakAlert>
  dismissedIds: Record<string, true>
  setConnected: (connected: boolean) => void
  seedLocations: (locations: LiveBusLocation[]) => void
  upsertLocation: (location: LiveBusLocation) => void
  setDelayAlert: (payload: {
    busId: string
    tripId?: string
    delayMinutes: number
    reason?: string
    timestamp?: string
  }) => void
  setBreakAlert: (payload: {
    busId: string
    tripId?: string
    onBreak: boolean
    reason?: string
    timestamp?: string
  }) => void
  dismissAlerts: (ids: string[]) => void
  restoreDismissedAlerts: () => void
  reset: () => void
}

function toTimestampMs(value?: string): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export const useFleetStore = create<FleetState>()((set) => ({
  isConnected: false,
  liveLocations: {},
  delayAlerts: {},
  breakAlerts: {},
  dismissedIds: {},

  setConnected: (isConnected) => set({ isConnected }),

  seedLocations: (locations) =>
    set((state) => {
      const next = { ...state.liveLocations }
      for (const incoming of locations) {
        if (!incoming?.busId) continue
        const existing = next[incoming.busId]
        // Do not overwrite a fresher live socket tick with an older HTTP snapshot.
        if (
          !existing ||
          toTimestampMs(incoming.lastUpdated) >= toTimestampMs(existing.lastUpdated)
        ) {
          next[incoming.busId] = {
            ...existing,
            ...incoming,
            bus: incoming.bus ?? existing?.bus,
          }
        }
      }
      return { liveLocations: next }
    }),

  upsertLocation: (incoming) =>
    set((state) => {
      if (!incoming?.busId) return state
      const existing = state.liveLocations[incoming.busId]
      // Do not overwrite a fresher location with an older or invalid-timestamp frame.
      if (
        existing &&
        toTimestampMs(incoming.lastUpdated) < toTimestampMs(existing.lastUpdated)
      ) {
        return state
      }
      return {
        liveLocations: {
          ...state.liveLocations,
          [incoming.busId]: {
            ...existing,
            ...incoming,
            bus: incoming.bus ?? existing?.bus,
          },
        },
      }
    }),

  setDelayAlert: (payload) =>
    set((state) => {
      if (!payload?.busId) return state
      const alertId = `delay:${payload.busId}`
      if (payload.delayMinutes <= 0) {
        if (!(payload.busId in state.delayAlerts) && !(alertId in state.dismissedIds)) {
          return state
        }
        const nextDelays = { ...state.delayAlerts }
        delete nextDelays[payload.busId]
        const nextDismissed = { ...state.dismissedIds }
        delete nextDismissed[alertId]
        return { delayAlerts: nextDelays, dismissedIds: nextDismissed }
      }

      const nextDelayMinutes = Math.floor(payload.delayMinutes)
      const existing = state.delayAlerts[payload.busId]
      let nextDismissed = state.dismissedIds
      if (
        alertId in state.dismissedIds &&
        existing?.delayMinutes !== nextDelayMinutes
      ) {
        nextDismissed = { ...state.dismissedIds }
        delete nextDismissed[alertId]
      }

      return {
        delayAlerts: {
          ...state.delayAlerts,
          [payload.busId]: {
            id: alertId,
            busId: payload.busId,
            tripId: payload.tripId,
            delayMinutes: nextDelayMinutes,
            reason: payload.reason,
            timestamp: payload.timestamp || new Date().toISOString(),
          },
        },
        dismissedIds: nextDismissed,
      }
    }),

  setBreakAlert: (payload) =>
    set((state) => {
      if (!payload?.busId) return state
      const alertId = `break:${payload.busId}`
      if (!payload.onBreak) {
        if (!(payload.busId in state.breakAlerts) && !(alertId in state.dismissedIds)) {
          return state
        }
        const nextBreaks = { ...state.breakAlerts }
        delete nextBreaks[payload.busId]
        const nextDismissed = { ...state.dismissedIds }
        delete nextDismissed[alertId]
        return { breakAlerts: nextBreaks, dismissedIds: nextDismissed }
      }

      return {
        breakAlerts: {
          ...state.breakAlerts,
          [payload.busId]: {
            id: alertId,
            busId: payload.busId,
            tripId: payload.tripId,
            onBreak: true,
            reason: payload.reason,
            timestamp: payload.timestamp || new Date().toISOString(),
          },
        },
      }
    }),

  dismissAlerts: (ids) =>
    set((state) => {
      if (ids.length === 0) return state
      const next = { ...state.dismissedIds }
      for (const id of ids) {
        next[id] = true
      }
      return { dismissedIds: next }
    }),

  restoreDismissedAlerts: () => set({ dismissedIds: {} }),

  reset: () =>
    set({
      isConnected: false,
      liveLocations: {},
      delayAlerts: {},
      breakAlerts: {},
      dismissedIds: {},
    }),
}))
