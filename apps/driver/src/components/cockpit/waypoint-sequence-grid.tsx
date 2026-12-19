import { memo } from "react"
import { CheckCircle2 } from "lucide-react"

import { useCockpitStore } from "@/stores/cockpit.store"
import type { RouteStopItem } from "@/types/driver"

interface WaypointSequenceGridProps {
  sortedStops: RouteStopItem[]
}

export const WaypointSequenceGrid = memo(function WaypointSequenceGrid({
  sortedStops,
}: WaypointSequenceGridProps) {
  const currentStopIndex = useCockpitStore((s) => s.currentStopIndex)
  const totalStops = Math.max(1, sortedStops.length)

  return (
    <div className="pt-4 border-t border-border/70 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Route Waypoint Sequence ({sortedStops.length}{" "}
          {sortedStops.length === 1 ? "station" : "stations"})
        </h3>
        <span className="text-xs text-muted-foreground font-mono tabular-nums">
          Waypoint {Math.min(currentStopIndex + 1, totalStops)} of {totalStops}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {sortedStops.map((rs, idx) => {
          const isPassed = idx < currentStopIndex
          const isCurrent = idx === currentStopIndex
          const name = rs.stop?.name || `Station ${idx + 1}`

          return (
            <div
              key={`${rs.stopId}-${idx}`}
              className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 transition-colors ${
                isCurrent
                  ? "bg-primary/10 border-primary text-foreground font-bold shadow-xs"
                  : isPassed
                    ? "bg-secondary/45 border-border/60 text-muted-foreground"
                    : "bg-card border-border/80 text-foreground"
              }`}
            >
              <div className="flex items-center justify-center shrink-0">
                {isPassed ? (
                  <div className="w-7 h-7 rounded-full bg-emerald-500/15 hud-phosphor-emerald flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  </div>
                ) : isCurrent ? (
                  <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center text-primary-foreground font-bold text-xs tabular-nums">
                    {rs.order ?? idx + 1}
                  </div>
                ) : (
                  <div className="w-7 h-7 rounded-full bg-secondary text-muted-foreground flex items-center justify-center text-xs font-mono tabular-nums border border-border">
                    {rs.order ?? idx + 1}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate font-semibold" title={name}>
                  {name}
                </div>
                <div className="text-xs text-muted-foreground">
                  {isCurrent ? "Current / En Route" : isPassed ? "Departed" : "Upcoming"}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
})
