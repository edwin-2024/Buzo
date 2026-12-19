import { useRef } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Loader2, Square } from "lucide-react"

import { EASE_OUT, prefersReducedMotion } from "@/lib/motion"
import { getSortedStops } from "@/lib/geo"
import { useFocusTrap } from "@/hooks/use-focus-trap"
import { useCockpitStore } from "@/stores/cockpit.store"
import type { TripItem } from "@/types/driver"

interface ConcludeTripModalProps {
  trip: TripItem | null
  isConcluding: boolean
  onClose: () => void
  onConfirm: (trip: TripItem) => void
}

function ModalProgressSummary({ trip }: { trip: TripItem }) {
  const routeProgressPct = useCockpitStore((s) => s.routeProgressPct)
  const currentStopIndex = useCockpitStore((s) => s.currentStopIndex)
  const totalStops = Math.max(1, getSortedStops(trip).length)

  return (
    <div className="p-3 rounded-xl bg-secondary/50 border border-border/80 flex items-center justify-between text-xs gap-3">
      <span className="text-muted-foreground font-medium">Progress Logged</span>
      <span className="font-mono font-bold tabular-nums text-foreground">
        {routeProgressPct}% • Waypoint {Math.min(currentStopIndex + 1, totalStops)} / {totalStops}
      </span>
    </div>
  )
}

export function ConcludeTripModal({
  trip,
  isConcluding,
  onClose,
  onConfirm,
}: ConcludeTripModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)
  const reduced = prefersReducedMotion()

  useFocusTrap({
    isOpen: Boolean(trip),
    onClose,
    containerRef: modalRef,
    canClose: !isConcluding,
  })

  return (
    <AnimatePresence>
      {trip && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4 safe-pb safe-px">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT }}
            onClick={() => {
              if (!isConcluding) onClose()
            }}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            aria-hidden="true"
          />

          <motion.div
            ref={modalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="conclude-modal-title"
            initial={{ opacity: 0, transform: reduced ? "scale(1)" : "scale(0.95)" }}
            animate={{ opacity: 1, transform: "scale(1)" }}
            exit={{ opacity: 0, transform: reduced ? "scale(1)" : "scale(0.95)" }}
            transition={{ duration: reduced ? 0 : 0.2, ease: EASE_OUT }}
            className="relative z-10 w-full max-w-md hud-card rounded-2xl p-6 space-y-5 shadow-2xl border border-border focus:outline-none"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-destructive/15 border border-destructive/30 text-destructive-ink flex items-center justify-center shrink-0">
                <Square className="w-5 h-5 fill-current" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2
                  id="conclude-modal-title"
                  className="text-lg font-extrabold text-foreground"
                >
                  Conclude Trip &amp; Release Coach?
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  This stops live telemetry transmission and marks{" "}
                  <strong className="text-foreground">{trip.route?.name}</strong> (Coach{" "}
                  <span className="font-mono">{trip.bus?.number || trip.busId}</span>) as
                  completed.
                </p>
              </div>
            </div>

            <ModalProgressSummary trip={trip} />

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={isConcluding}
                onClick={onClose}
                className="hud-tap-target flex-1 py-3 px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground border border-border text-sm font-bold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                Keep Driving
              </button>
              <button
                type="button"
                disabled={isConcluding}
                onClick={() => onConfirm(trip)}
                className="hud-tap-target flex-1 py-3 px-4 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                {isConcluding && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{isConcluding ? "Concluding..." : "Confirm & Release"}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
