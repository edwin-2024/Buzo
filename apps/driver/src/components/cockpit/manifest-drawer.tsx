import { useRef } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Users, X } from "lucide-react"

import { formatDepartureTime } from "@/lib/geo"
import { EASE_DRAWER, EASE_OUT, prefersReducedMotion } from "@/lib/motion"
import { useFocusTrap } from "@/hooks/use-focus-trap"
import { PassengerManifestPanel } from "@/components/cockpit/passenger-manifest-panel"
import type { TripItem } from "@/types/driver"

interface ManifestDrawerProps {
  trip: TripItem | null
  boardedMap: Record<string, boolean>
  onClose: () => void
  onToggleBoarded: (tripId: string, bookingId: string) => void
  onManifestCountChange: (tripId: string, total: number) => void
}

export function ManifestDrawer({
  trip,
  boardedMap,
  onClose,
  onToggleBoarded,
  onManifestCountChange,
}: ManifestDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null)
  const reduced = prefersReducedMotion()

  useFocusTrap({
    isOpen: Boolean(trip),
    onClose,
    containerRef: drawerRef,
  })

  return (
    <AnimatePresence>
      {trip && (
        <div className="fixed inset-0 z-[1150] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: EASE_OUT }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            aria-hidden="true"
          />
          <motion.aside
            ref={drawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manifest-drawer-title"
            initial={{ transform: reduced ? "translateX(0%)" : "translateX(100%)", opacity: reduced ? 0 : 1 }}
            animate={{ transform: "translateX(0%)", opacity: 1 }}
            exit={{ transform: reduced ? "translateX(0%)" : "translateX(100%)", opacity: reduced ? 0 : 1 }}
            transition={{ duration: reduced ? 0 : 0.28, ease: EASE_DRAWER }}
            className="relative z-10 w-full max-w-lg bg-card border-l border-border shadow-2xl h-full flex flex-col safe-pt safe-pb focus:outline-none"
          >
            <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-primary/15 text-primary-ink shrink-0">
                  <Users className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="manifest-drawer-title"
                    className="text-base font-bold text-foreground truncate"
                  >
                    Curbside Boarding Manifest
                  </h2>
                  <p className="text-xs text-muted-foreground truncate">
                    {trip.route?.name} • Dep {formatDepartureTime(trip.departureTime)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close manifest drawer"
                className="hud-tap-target px-3 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              <PassengerManifestPanel
                tripId={trip.id}
                routeName={trip.route?.name}
                boardedMap={boardedMap}
                onToggleBoarded={onToggleBoarded}
                onManifestCountChange={onManifestCountChange}
              />
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  )
}
