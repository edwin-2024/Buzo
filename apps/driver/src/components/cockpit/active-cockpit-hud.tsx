import { memo, useMemo } from "react"
import { motion } from "motion/react"
import {
  AlertTriangle,
  Bus,
  ChevronRight,
  Coffee,
  Compass,
  Gauge,
  LocateFixed,
  Play,
  Radio,
  Route,
  SlidersHorizontal,
  Square,
  Timer,
  Users,
} from "lucide-react"

import {
  compassDirection,
  formatEtaMinutes,
  getSortedStops,
  getValidStops,
} from "@/lib/geo"
import { EASE_OUT, prefersReducedMotion } from "@/lib/motion"
import { useCockpitStore } from "@/stores/cockpit.store"
import { LiveRouteMap } from "@/components/cockpit/live-route-map"
import { DelayBroadcastPanel } from "@/components/cockpit/delay-broadcast-panel"
import { WaypointSequenceGrid } from "@/components/cockpit/waypoint-sequence-grid"
import { PassengerManifestPanel } from "@/components/cockpit/passenger-manifest-panel"
import type { CockpitTab, RouteStopItem, TripItem } from "@/types/driver"

/**
 * High-frequency status chips isolated so delay/break changes don't rebuild the whole HUD.
 */
function StatusChips({ coachLabel }: { coachLabel: string }) {
  const isOnBreak = useCockpitStore((s) => s.isOnBreak)
  const telemetryMode = useCockpitStore((s) => s.telemetryMode)
  const activeDelay = useCockpitStore((s) => s.activeDelay)

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-primary/12 text-primary-ink border border-primary/30 flex items-center gap-1.5">
        <Bus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Coach {coachLabel}</span>
      </span>

      {isOnBreak ? (
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/15 hud-phosphor-amber border border-amber-600/35 dark:border-amber-400/35 flex items-center gap-1.5">
          <Coffee className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Rest Break Active</span>
        </span>
      ) : (
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/12 hud-phosphor-emerald border border-emerald-600/30 dark:border-emerald-400/30 flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Live En Route</span>
        </span>
      )}

      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-secondary text-secondary-foreground border border-border">
        {telemetryMode === "simulator" ? "Simulator" : "Device GPS"}
      </span>

      {activeDelay && (
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-destructive/15 text-destructive-ink border border-destructive/35 flex items-center gap-1.5 tabular-nums">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>+{activeDelay.minutes}m Delay</span>
        </span>
      )}
    </div>
  )
}

function NextStopHeroLine({ sortedStops }: { sortedStops: RouteStopItem[] }) {
  const currentStopIndex = useCockpitStore((s) => s.currentStopIndex)
  const currentStopName = sortedStops[currentStopIndex]?.stop?.name || "Depot"
  const nextStopName = sortedStops[currentStopIndex + 1]?.stop?.name || "Terminal Station"

  return (
    <div className="flex items-center gap-2 text-xs sm:text-sm text-muted-foreground flex-wrap">
      <span>
        Current: <strong className="text-foreground font-semibold">{currentStopName}</strong>
      </span>
      <ChevronRight className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
      <span>
        Next:{" "}
        <strong className="text-primary-ink font-extrabold text-sm sm:text-base">
          {nextStopName}
        </strong>
      </span>
    </div>
  )
}

/**
 * Glanceable 1Hz cab telemetry strip: ground speed, compass heading, remaining km, ETA.
 */
function GlanceableTelemetryStrip() {
  const livePosition = useCockpitStore((s) => s.livePosition)
  const isOnBreak = useCockpitStore((s) => s.isOnBreak)
  const speedKmh = useCockpitStore((s) => s.speedKmh)
  const telemetryMode = useCockpitStore((s) => s.telemetryMode)
  const remainingKm = useCockpitStore((s) => s.remainingKm)

  const displaySpeed = isOnBreak
    ? 0
    : livePosition?.speed ?? (telemetryMode === "simulator" ? speedKmh : 0)
  const headingDeg = Math.round(livePosition?.heading ?? 0)
  const compass = compassDirection(headingDeg)
  const remainingLabel =
    remainingKm !== null && Number.isFinite(remainingKm)
      ? `${remainingKm.toFixed(1)} km`
      : "—"
  const etaLabel = isOnBreak ? "Paused" : formatEtaMinutes(remainingKm, displaySpeed)

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
      {/* Ground Speed */}
      <div className="flex items-center gap-3 px-3.5 py-2.5 sm:py-3 rounded-2xl bg-secondary/65 border border-border/80">
        <div
          className={`p-2 rounded-xl shrink-0 ${
            isOnBreak ? "bg-amber-500/20 hud-phosphor-amber" : "bg-primary/15 text-primary-ink"
          }`}
        >
          <Gauge className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Speed</p>
          <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-foreground tracking-tight leading-none mt-0.5">
            {displaySpeed}{" "}
            <span className="text-xs font-semibold text-muted-foreground font-sans">km/h</span>
          </div>
        </div>
      </div>

      {/* Heading Compass */}
      <div className="flex items-center gap-3 px-3.5 py-2.5 sm:py-3 rounded-2xl bg-secondary/65 border border-border/80">
        <div className="p-2 rounded-xl bg-primary/15 text-primary-ink shrink-0">
          <Compass className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Heading</p>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-foreground leading-none mt-0.5">
            {headingDeg}°{" "}
            <span className="text-xs font-bold text-primary-ink font-sans">{compass}</span>
          </div>
        </div>
      </div>

      {/* Remaining Distance */}
      <div className="flex items-center gap-3 px-3.5 py-2.5 sm:py-3 rounded-2xl bg-secondary/65 border border-border/80">
        <div className="p-2 rounded-xl bg-primary/15 text-primary-ink shrink-0">
          <Route className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Remaining</p>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-foreground leading-none mt-0.5 truncate">
            {remainingLabel}
          </div>
        </div>
      </div>

      {/* ETA */}
      <div className="flex items-center gap-3 px-3.5 py-2.5 sm:py-3 rounded-2xl bg-secondary/65 border border-border/80">
        <div className="p-2 rounded-xl bg-primary/15 text-primary-ink shrink-0">
          <Timer className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">ETA</p>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-foreground leading-none mt-0.5 truncate">
            {etaLabel}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * GPU-composited scaleX route progress bar (never animates width or fakes >0% at start).
 */
function RouteProgressBar({ totalStops }: { totalStops: number }) {
  const routeProgressPct = useCockpitStore((s) => s.routeProgressPct)
  const currentStopIndex = useCockpitStore((s) => s.currentStopIndex)
  const safeTotal = Math.max(1, totalStops)
  const clampedPct = Math.max(0, Math.min(100, routeProgressPct))

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-muted-foreground">Route Progress</span>
        <span className="font-mono font-bold tabular-nums text-primary-ink">
          {clampedPct}% • Waypoint {Math.min(currentStopIndex + 1, safeTotal)} of {safeTotal}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Route progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedPct}
        className="w-full h-2.5 rounded-full bg-background border border-border/70 overflow-hidden"
      >
        <div
          className="h-full w-full bg-primary origin-left transition-transform duration-300 ease-out will-change-transform"
          style={{ transform: `scaleX(${clampedPct / 100})` }}
        />
      </div>
    </div>
  )
}

function TelemetryControlsBar({
  totalStops,
  onRetryGps,
}: {
  totalStops: number
  onRetryGps: () => void
}) {
  const telemetryMode = useCockpitStore((s) => s.telemetryMode)
  const setTelemetryMode = useCockpitStore((s) => s.setTelemetryMode)
  const speedKmh = useCockpitStore((s) => s.speedKmh)
  const setSpeedKmh = useCockpitStore((s) => s.setSpeedKmh)
  const gpsError = useCockpitStore((s) => s.gpsError)
  const simulationWarning = useCockpitStore((s) => s.simulationWarning)
  const accuracy = useCockpitStore((s) => s.livePosition?.accuracy)
  const setGpsError = useCockpitStore((s) => s.setGpsError)

  return (
    <div className="p-4 rounded-2xl bg-secondary/45 border border-border/80 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground flex items-center gap-1.5 mr-1">
            <SlidersHorizontal className="w-4 h-4 text-primary-ink" aria-hidden="true" />
            <span>Telemetry Source</span>
          </span>
          <div className="inline-flex p-1 rounded-xl bg-background border border-border gap-1">
            <button
              type="button"
              aria-pressed={telemetryMode === "simulator"}
              onClick={() => setTelemetryMode("simulator")}
              className={`hud-tap-target px-3.5 py-2 rounded-lg text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                telemetryMode === "simulator"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Route Simulator
            </button>
            <button
              type="button"
              aria-pressed={telemetryMode === "gps"}
              onClick={() => setTelemetryMode("gps")}
              className={`hud-tap-target px-3.5 py-2 rounded-lg text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                telemetryMode === "gps"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Device GPS
            </button>
          </div>
        </div>

        {telemetryMode === "simulator" ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 lg:max-w-md">
            <label
              htmlFor="sim-speed-slider"
              className="text-xs font-semibold text-muted-foreground whitespace-nowrap"
            >
              Cruise Speed
            </label>
            <input
              id="sim-speed-slider"
              type="range"
              min={30}
              max={100}
              step={5}
              value={speedKmh}
              onChange={(e) => setSpeedKmh(Number(e.target.value))}
              className="cab-slider w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            />
            <span className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-mono font-bold tabular-nums text-foreground shrink-0 text-center min-w-[78px]">
              {speedKmh} km/h
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-background border border-border font-semibold text-foreground">
              <LocateFixed className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
              {gpsError
                ? "GPS Unavailable"
                : accuracy
                  ? `GPS Locked (±${accuracy}m)`
                  : "Acquiring GPS Signal..."}
            </span>
          </div>
        )}
      </div>

      <RouteProgressBar totalStops={totalStops} />

      {simulationWarning && telemetryMode === "simulator" && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-amber-500/12 border border-amber-600/35 dark:border-amber-400/35 hud-phosphor-amber text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{simulationWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setTelemetryMode("gps")}
            className="hud-tap-target px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            Switch to Device GPS
          </button>
        </div>
      )}

      {gpsError && telemetryMode === "gps" && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive-ink text-xs font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{gpsError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setGpsError(null)
                onRetryGps()
              }}
              className="hud-tap-target px-3 py-2 rounded-lg bg-card border border-border text-foreground font-bold text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              Retry GPS
            </button>
            <button
              type="button"
              onClick={() => setTelemetryMode("simulator")}
              className="hud-tap-target px-3 py-2 rounded-lg bg-primary text-primary-foreground font-bold text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              Use Simulator
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function BreakActionButton({
  className = "",
  onToggleBreak,
}: {
  className?: string
  onToggleBreak: () => void
}) {
  const isOnBreak = useCockpitStore((s) => s.isOnBreak)

  return (
    <button
      type="button"
      aria-pressed={isOnBreak}
      onClick={onToggleBreak}
      className={`hud-tap-target flex items-center justify-center gap-2 px-5 rounded-xl font-bold text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer ${
        isOnBreak
          ? "bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold"
          : "bg-amber-500/15 hover:bg-amber-500/25 hud-phosphor-amber border border-amber-600/35 dark:border-amber-400/35"
      } ${className}`}
    >
      {isOnBreak ? (
        <>
          <Play className="h-4 w-4 fill-slate-950 shrink-0" aria-hidden="true" />
          <span>Resume Driving</span>
        </>
      ) : (
        <>
          <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Rest Break</span>
        </>
      )}
    </button>
  )
}

interface ActiveCockpitHudProps {
  trip: TripItem
  cockpitTab: CockpitTab
  onTabChange: (tab: CockpitTab) => void
  boardedMap: Record<string, boolean>
  manifestTotal?: number
  mapFitCount: number
  onRequestFit: () => void
  onToggleBreak: () => void
  onOpenConclude: () => void
  onReportDelay: (minutes: number, reason: string) => void
  onToggleBoarded: (tripId: string, bookingId: string) => void
  onManifestCountChange: (tripId: string, total: number) => void
  onRetryGps: () => void
}

export const ActiveCockpitHud = memo(function ActiveCockpitHud({
  trip,
  cockpitTab,
  onTabChange,
  boardedMap,
  manifestTotal,
  mapFitCount,
  onRequestFit,
  onToggleBreak,
  onOpenConclude,
  onReportDelay,
  onToggleBoarded,
  onManifestCountChange,
  onRetryGps,
}: ActiveCockpitHudProps) {
  const isOnBreak = useCockpitStore((s) => s.isOnBreak)
  const reduced = prefersReducedMotion()

  const sortedStops = useMemo(() => getSortedStops(trip), [trip])
  const validStops = useMemo(() => getValidStops(sortedStops), [sortedStops])
  const routePolylinePoints = useMemo<[number, number][]>(
    () => validStops.map((s) => [s.lat, s.lng]),
    [validStops]
  )
  const coachLabel = trip.bus?.number || trip.busId || "COACH"
  const boardedCount = useMemo(
    () => Object.values(boardedMap).filter(Boolean).length,
    [boardedMap]
  )

  return (
    <>
      <motion.section
        key={trip.id}
        initial={{ opacity: 0, y: reduced ? 0 : 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduced ? 0 : 8 }}
        transition={{ duration: reduced ? 0 : 0.22, ease: EASE_OUT }}
        aria-label="Active Driver Cockpit"
        className={`p-4 sm:p-6 rounded-2xl border transition-colors duration-200 hud-card space-y-4 sm:space-y-5 ${
          isOnBreak
            ? "bg-amber-950/10 border-amber-600/45 dark:border-amber-400/45 ring-1 ring-amber-500/25"
            : "border-primary/40 ring-1 ring-primary/20"
        }`}
      >
        {/* Hero Row */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-border/70">
          <div className="space-y-2 min-w-0">
            <StatusChips coachLabel={coachLabel} />
            <h1
              className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight truncate"
              title={trip.route.name}
            >
              {trip.route.name}
            </h1>
            <NextStopHeroLine sortedStops={sortedStops} />
          </div>

          {/* Desktop Primary Action Buttons (mobile uses thumb-zone bottom bar) */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0 pt-1">
            <BreakActionButton className="py-3" onToggleBreak={onToggleBreak} />
            <button
              type="button"
              onClick={onOpenConclude}
              className="hud-tap-target flex items-center justify-center gap-2 py-3 px-5 bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-xl font-bold text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer"
            >
              <Square className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
              <span>Conclude Trip</span>
            </button>
          </div>
        </div>

        {/* Glanceable Telemetry Strip */}
        <GlanceableTelemetryStrip />

        {/* Cockpit HUD Sub-Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Cockpit views"
          className="inline-flex flex-wrap sm:flex-nowrap gap-1.5 p-1 rounded-2xl bg-secondary/70 border border-border/80 w-full sm:w-auto"
        >
          <button
            id="cockpit-tab-navigation"
            type="button"
            role="tab"
            aria-controls="cockpit-panel-navigation"
            aria-selected={cockpitTab === "navigation"}
            onClick={() => onTabChange("navigation")}
            className={`hud-tap-target flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
              cockpitTab === "navigation"
                ? "bg-card text-foreground shadow-sm border border-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Compass className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
            <span>Navigation</span>
          </button>

          <button
            id="cockpit-tab-manifest"
            type="button"
            role="tab"
            aria-controls="cockpit-panel-manifest"
            aria-selected={cockpitTab === "manifest"}
            onClick={() => onTabChange("manifest")}
            className={`hud-tap-target flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
              cockpitTab === "manifest"
                ? "bg-card text-foreground shadow-sm border border-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Users className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
            <span>Manifest</span>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono tabular-nums bg-primary/15 text-primary-ink border border-primary/25">
              {manifestTotal !== undefined ? `${boardedCount}/${manifestTotal}` : boardedCount}
            </span>
          </button>
        </div>

        {cockpitTab === "manifest" ? (
          <div
            id="cockpit-panel-manifest"
            role="tabpanel"
            aria-labelledby="cockpit-tab-manifest"
            className="p-4 sm:p-5 rounded-2xl bg-secondary/25 border border-border/80"
          >
            <PassengerManifestPanel
              tripId={trip.id}
              routeName={trip.route.name}
              boardedMap={boardedMap}
              onToggleBoarded={onToggleBoarded}
              onManifestCountChange={onManifestCountChange}
            />
          </div>
        ) : (
          <div
            id="cockpit-panel-navigation"
            role="tabpanel"
            aria-labelledby="cockpit-tab-navigation"
            className="flex flex-col gap-5"
          >
            {/* Mobile shows map above controls so the live route is immediately visible above the fold */}
            <div className="order-2 lg:order-1">
              <TelemetryControlsBar totalStops={sortedStops.length} onRetryGps={onRetryGps} />
            </div>

            <div className="order-1 lg:order-2 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7">
                <LiveRouteMap
                  tripId={trip.id}
                  routeName={trip.route.name}
                  coachLabel={coachLabel}
                  validStops={validStops}
                  routePolylinePoints={routePolylinePoints}
                  fitRequestCount={mapFitCount}
                  onRequestFit={onRequestFit}
                />
              </div>

              <div className="lg:col-span-5">
                <DelayBroadcastPanel onReportDelay={onReportDelay} />
              </div>
            </div>

            <div className="order-3">
              <WaypointSequenceGrid sortedStops={sortedStops} />
            </div>
          </div>
        )}
      </motion.section>

      {/* Mobile Thumb-Zone Bottom Action Bar */}
      <div
        role="region"
        aria-label="Quick trip actions"
        className="lg:hidden fixed inset-x-0 bottom-0 z-30 border-t border-border/85 bg-card/95 backdrop-blur-md safe-px pt-2.5 safe-pb shadow-[0_-6px_24px_rgb(0_0_0/0.14)]"
      >
        <div className="grid grid-cols-2 gap-2.5 max-w-xl mx-auto">
          <BreakActionButton className="min-h-[52px] w-full" onToggleBreak={onToggleBreak} />
          <button
            type="button"
            onClick={onOpenConclude}
            className="hud-tap-target min-h-[52px] w-full flex items-center justify-center gap-2 px-4 bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-xl font-bold text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <Square className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
            <span>Conclude</span>
          </button>
        </div>
      </div>
    </>
  )
})
