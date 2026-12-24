import { create } from "zustand"
import type { DelayInfo, LiveTelemetry, TelemetryMode } from "@/types/driver"

interface CockpitTelemetryState {
  telemetryMode: TelemetryMode
  livePosition: LiveTelemetry | null
  routeProgressPct: number
  remainingKm: number | null
  currentStopIndex: number
  speedKmh: number
  gpsError: string | null
  simulationWarning: string | null
  isSocketConnected: boolean
  isOnline: boolean
  isOnBreak: boolean
  activeDelay: DelayInfo | null
  queuedPatchCount: number
  announcement: string
  announcementSeq: number

  setTelemetryMode: (mode: TelemetryMode) => void
  setLivePosition: (pos: LiveTelemetry | null) => void
  setRouteProgressPct: (pct: number) => void
  setRemainingKm: (km: number | null) => void
  setCurrentStopIndex: (idx: number) => void
  setSpeedKmh: (speed: number) => void
  setGpsError: (msg: string | null) => void
  setSimulationWarning: (msg: string | null) => void
  setSocketConnected: (connected: boolean) => void
  setIsOnline: (online: boolean) => void
  setIsOnBreak: (onBreak: boolean) => void
  setActiveDelay: (delay: DelayInfo | null) => void
  setQueuedPatchCount: (count: number) => void
  announce: (message: string) => void
  resetTripTelemetry: (initialPosition?: LiveTelemetry | null, initialRemainingKm?: number | null) => void
  clearTripWarnings: () => void
}

function getInitialOnline(): boolean {
  if (typeof navigator === "undefined") return true
  return navigator.onLine
}

export const useCockpitStore = create<CockpitTelemetryState>()((set) => ({
  telemetryMode: "simulator",
  livePosition: null,
  routeProgressPct: 0,
  remainingKm: null,
  currentStopIndex: 0,
  speedKmh: 60,
  gpsError: null,
  simulationWarning: null,
  isSocketConnected: false,
  isOnline: getInitialOnline(),
  isOnBreak: false,
  activeDelay: null,
  queuedPatchCount: 0,
  announcement: "",
  announcementSeq: 0,

  setTelemetryMode: (telemetryMode) => set({ telemetryMode }),
  setLivePosition: (livePosition) => set({ livePosition }),
  setRouteProgressPct: (routeProgressPct) => set({ routeProgressPct }),
  setRemainingKm: (remainingKm) => set({ remainingKm }),
  setCurrentStopIndex: (currentStopIndex) => set({ currentStopIndex }),
  setSpeedKmh: (speedKmh) => set({ speedKmh }),
  setGpsError: (gpsError) => set({ gpsError }),
  setSimulationWarning: (simulationWarning) => set({ simulationWarning }),
  setSocketConnected: (isSocketConnected) => set({ isSocketConnected }),
  setIsOnline: (isOnline) => set({ isOnline }),
  setIsOnBreak: (isOnBreak) => set({ isOnBreak }),
  setActiveDelay: (activeDelay) => set({ activeDelay }),
  setQueuedPatchCount: (queuedPatchCount) => set({ queuedPatchCount }),
  announce: (message) =>
    set((s) => ({
      announcement: message,
      announcementSeq: s.announcementSeq + 1,
    })),
  resetTripTelemetry: (initialPosition = null, initialRemainingKm = null) =>
    set({
      livePosition: initialPosition,
      routeProgressPct: 0,
      remainingKm: initialRemainingKm,
      currentStopIndex: 0,
      isOnBreak: false,
      activeDelay: null,
      gpsError: null,
      simulationWarning: null,
    }),
  clearTripWarnings: () =>
    set({
      gpsError: null,
      simulationWarning: null,
    }),
}))
