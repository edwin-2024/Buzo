import { memo, useMemo, useState } from "react"
import {
  AlertTriangle,
  Bus,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  RotateCcw,
  Users,
} from "lucide-react"

import { formatDepartureTime, getSortedStops } from "@/lib/geo"
import type { RosterFilter, TripItem } from "@/types/driver"

function getTripStatusBadgeClass(status: string): string {
  switch (status) {
    case "IN_PROGRESS":
      return "bg-emerald-500/12 border-emerald-600/30 dark:border-emerald-400/30 hud-phosphor-emerald"
    case "BOARDING":
      return "bg-amber-500/12 border-amber-600/35 dark:border-amber-400/35 hud-phosphor-amber"
    case "COMPLETED":
      return "bg-muted text-muted-foreground border-border"
    case "CANCELLED":
      return "bg-destructive/12 text-destructive-ink border-destructive/30"
    default:
      return "bg-primary/10 text-primary-ink border-primary/25"
  }
}

interface TripRosterProps {
  trips: TripItem[] | undefined
  isLoading: boolean
  isError: boolean
  errorMessage?: string
  activeTripId: string | null
  headingAs: "h1" | "h2"
  onRetry: () => void
  onStartTrip: (trip: TripItem) => void
  onOpenManifest: (trip: TripItem) => void
}

export const TripRoster = memo(function TripRoster({
  trips,
  isLoading,
  isError,
  errorMessage,
  activeTripId,
  headingAs,
  onRetry,
  onStartTrip,
  onOpenManifest,
}: TripRosterProps) {
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>("active")
  const Heading = headingAs

  const activeUpcomingCount = useMemo(
    () =>
      (trips ?? []).filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED").length,
    [trips]
  )
  const completedCount = useMemo(
    () =>
      (trips ?? []).filter((t) => t.status === "COMPLETED" || t.status === "CANCELLED").length,
    [trips]
  )

  const filteredTrips = useMemo(() => {
    if (!trips) return []
    if (rosterFilter === "active") {
      return trips.filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED")
    }
    if (rosterFilter === "completed") {
      return trips.filter((t) => t.status === "COMPLETED" || t.status === "CANCELLED")
    }
    return trips
  }, [trips, rosterFilter])

  const filterTabs = [
    { id: "active" as const, label: "Active / Upcoming", count: activeUpcomingCount },
    { id: "completed" as const, label: "Completed", count: completedCount },
    { id: "all" as const, label: "All", count: trips?.length ?? 0 },
  ]

  return (
    <section aria-label="Assigned Transit Schedules" className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <Heading className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Assigned Transit Schedules
          </Heading>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Inspect passenger manifests curbside or launch live in-cab telemetry.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter assigned trips"
          className="flex items-center gap-1 p-1 rounded-xl bg-secondary/70 border border-border/80 self-start md:self-auto overflow-x-auto max-w-full scrollbar-none"
        >
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={rosterFilter === tab.id}
              onClick={() => setRosterFilter(tab.id)}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.965] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer touch-manipulation ${
                rosterFilter === tab.id
                  ? "bg-card text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              <span className="px-1.5 py-0.5 rounded-md bg-secondary text-xs font-mono tabular-nums text-muted-foreground">
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div
          role="status"
          aria-label="Retrieving duty schedules"
          className="flex flex-col items-center justify-center py-16 space-y-3"
        >
          <Loader2 className="h-8 w-8 animate-spin text-primary-ink" aria-hidden="true" />
          <p className="text-xs text-muted-foreground font-medium">
            Retrieving duty schedules...
          </p>
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="hud-card rounded-2xl p-8 sm:p-10 text-center space-y-4 border-destructive/30"
        >
          <div className="mx-auto w-14 h-14 bg-destructive/12 rounded-2xl flex items-center justify-center border border-destructive/30 text-destructive-ink">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-base font-bold text-foreground">
              Failed to Load Assigned Schedules
            </h3>
            <p className="text-xs text-muted-foreground">
              {errorMessage ||
                "Could not reach dispatch server to retrieve your duty roster. Check connectivity and try again."}
            </p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="hud-tap-target inline-flex items-center gap-2 py-2.5 px-5 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Retry Loading Roster</span>
          </button>
        </div>
      ) : !trips || trips.length === 0 ? (
        <div className="hud-card rounded-2xl p-10 sm:p-12 text-center space-y-4">
          <div className="mx-auto w-16 h-16 bg-secondary/80 rounded-2xl flex items-center justify-center border border-border/70">
            <MapPin className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-lg font-bold text-foreground">
              No Trips Assigned to Your Cockpit
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground">
              You currently have no scheduled runs. Contact dispatch if you expect a duty
              assignment, or refresh below.
            </p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="hud-tap-target inline-flex items-center gap-2 py-2.5 px-5 rounded-xl text-xs font-bold bg-secondary hover:bg-secondary/80 text-foreground border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Refresh Schedules</span>
          </button>
        </div>
      ) : filteredTrips.length === 0 ? (
        <div className="hud-card rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm font-bold text-foreground">
            No {rosterFilter === "active" ? "active or upcoming" : "completed"} trips found
          </p>
          <button
            type="button"
            onClick={() => setRosterFilter("all")}
            className="hud-tap-target px-4 py-2 rounded-xl bg-secondary border border-border text-xs font-bold hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            Show All {trips.length} {trips.length === 1 ? "Trip" : "Trips"}
          </button>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredTrips.map((trip) => {
            const isActive = activeTripId === trip.id
            const sortedTripStops = getSortedStops(trip)
            const isCompleted = trip.status === "COMPLETED"
            const isCancelled = trip.status === "CANCELLED"
            const hasAnotherActiveTrip = Boolean(activeTripId) && !isActive

            return (
              <article
                key={trip.id}
                className={`hud-card rounded-2xl overflow-hidden transition-colors duration-200 flex flex-col justify-between ${
                  isActive
                    ? "border-primary ring-1 ring-primary shadow-lg shadow-primary/10"
                    : "hover:border-primary/50"
                }`}
              >
                <div>
                  <div
                    className={`px-5 py-4 border-b border-border/70 flex justify-between items-center gap-2 ${
                      isActive ? "bg-primary/10" : "bg-secondary/30"
                    }`}
                  >
                    <span
                      className="font-bold text-foreground text-sm flex items-center gap-2 min-w-0"
                      title={trip.route?.name}
                    >
                      <Bus className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
                      <span className="truncate">{trip.route?.name || "Assigned Route"}</span>
                    </span>
                    <span
                      className={`px-2.5 py-0.5 text-xs font-bold rounded-full border shrink-0 whitespace-nowrap ${getTripStatusBadgeClass(
                        trip.status
                      )}`}
                    >
                      {trip.status}
                    </span>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3 text-xs bg-secondary/40 p-3 rounded-xl border border-border/60">
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">
                          Scheduled Dep
                        </p>
                        <p className="font-bold tabular-nums text-foreground mt-0.5 text-sm">
                          {formatDepartureTime(trip.departureTime)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">
                          Assigned Coach
                        </p>
                        <p className="font-mono font-bold text-foreground mt-0.5 truncate text-sm">
                          {trip.bus?.number || trip.busId}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Route Stations ({sortedTripStops.length})
                      </p>
                      <div className="max-h-52 overflow-y-auto bg-secondary/30 rounded-xl p-2.5 border border-border/60 space-y-1.5 text-xs">
                        {sortedTripStops.length === 0 ? (
                          <p className="text-muted-foreground py-2 text-center">
                            No stops assigned
                          </p>
                        ) : (
                          sortedTripStops.map((rs, idx) => (
                            <div
                              key={`${rs.stopId}-${idx}`}
                              className="flex items-center gap-2 py-0.5 text-muted-foreground min-w-0"
                            >
                              <span className="w-5 h-5 rounded-full bg-secondary border border-border text-xs font-mono tabular-nums flex items-center justify-center shrink-0 text-foreground">
                                {rs.order ?? idx + 1}
                              </span>
                              <span
                                className="truncate"
                                title={rs.stop?.name || `Stop ${idx + 1}`}
                              >
                                {rs.stop?.name || `Stop ${idx + 1}`}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-5 pb-5 pt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenManifest(trip)}
                    className="hud-tap-target px-3.5 py-2.5 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground border border-border text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    title="View passenger boarding manifest"
                  >
                    <Users className="w-4 h-4 text-primary-ink" aria-hidden="true" />
                    <span>Manifest</span>
                  </button>

                  <div className="flex-1 min-w-0">
                    {isActive ? (
                      <div className="min-h-[48px] px-3 py-2.5 rounded-xl bg-primary/12 border border-primary/30 text-center text-xs font-bold text-primary-ink flex items-center justify-center">
                        Active in HUD
                      </div>
                    ) : hasAnotherActiveTrip ? (
                      <button
                        type="button"
                        disabled
                        className="min-h-[48px] w-full py-2.5 px-3 bg-secondary text-muted-foreground rounded-xl font-medium text-xs cursor-not-allowed opacity-70"
                      >
                        Another trip active
                      </button>
                    ) : isCancelled ? (
                      <button
                        type="button"
                        disabled
                        className="min-h-[48px] w-full py-2.5 px-3 bg-secondary text-muted-foreground rounded-xl font-semibold text-xs cursor-not-allowed opacity-75"
                      >
                        Trip Cancelled
                      </button>
                    ) : isCompleted ? (
                      import.meta.env.DEV ? (
                        <button
                          type="button"
                          onClick={() => onStartTrip(trip)}
                          className="hud-tap-target w-full flex items-center justify-center gap-1.5 py-2.5 px-3 bg-secondary hover:bg-primary hover:text-primary-foreground text-foreground border border-border rounded-xl font-bold text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        >
                          <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Re-run Demo</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="min-h-[48px] w-full py-2.5 px-3 bg-secondary text-muted-foreground rounded-xl font-semibold text-xs cursor-not-allowed opacity-75"
                        >
                          Trip Completed
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStartTrip(trip)}
                        className="hud-tap-target w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl font-bold text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                        <span>
                          {trip.status === "IN_PROGRESS" ? "Resume Cockpit" : "Start Cockpit"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
})
