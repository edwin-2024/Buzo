import { memo } from "react"
import { Clock, Sparkles } from "lucide-react"

import { resolveSeatPricing } from "@/lib/seat-pricing"
import type { TripSeat } from "@/lib/routes"
import { cn } from "@/lib/utils"

interface SeatButtonProps {
  seatNumber: number
  seat: TripSeat | undefined
  isSelected: boolean
  isTripInactive?: boolean
  onToggle: (seatId: string) => void
  onInspect: (seatNumber: number | null) => void
}

export const SeatButton = memo(function SeatButton({
  seatNumber,
  seat,
  isSelected,
  isTripInactive = false,
  onToggle,
  onInspect,
}: SeatButtonProps) {
  const isBooked = seat?.status === "BOOKED"
  const isReserved = seat?.status === "RESERVED"
  const isUnavailable = isTripInactive || !seat || isBooked || isReserved
  const pricing = resolveSeatPricing(seat, seatNumber)
  const isFrontRow = seatNumber >= 1 && seatNumber <= 8
  const isWindow = seatNumber % 4 === 1 || seatNumber % 4 === 0

  return (
    <button
      type="button"
      disabled={isUnavailable}
      aria-pressed={isSelected}
      aria-label={
        isBooked
          ? `Seat ${seatNumber}, booked`
          : isReserved
            ? `Seat ${seatNumber}, held in checkout`
            : isTripInactive
              ? `Seat ${seatNumber}, unavailable`
              : `Seat ${seatNumber}, ${pricing.name}, ₹${pricing.price}${
                  isSelected ? ", selected" : ""
                }`
      }
      onMouseEnter={() => onInspect(seatNumber)}
      onMouseLeave={() => onInspect(null)}
      onFocus={() => onInspect(seatNumber)}
      onBlur={() => onInspect(null)}
      onClick={() => {
        if (!seat || isUnavailable) return
        onToggle(seat.id)
      }}
      title={
        isBooked
          ? `Seat ${seatNumber} (Booked)`
          : isReserved
            ? `Seat ${seatNumber} · Held in checkout`
            : `Seat ${seatNumber} · ${pricing.name} (₹${pricing.price})`
      }
      className={cn(
        "btn-tactile relative flex h-15 w-[52px] sm:w-[58px] shrink-0 flex-col items-center justify-center rounded-t-lg rounded-b-md border font-mono text-xs font-semibold tabular-nums select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card",
        isBooked
          ? "cursor-not-allowed border-border bg-muted text-muted-foreground line-through decoration-muted-foreground/60"
          : isReserved
            ? "cursor-not-allowed border-amber-500/45 bg-amber-500/12 text-warning"
            : isTripInactive
              ? "cursor-not-allowed border-border bg-muted/60 text-muted-foreground"
              : isSelected
                ? "cursor-pointer border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/35"
                : isFrontRow
                  ? "cursor-pointer border-amber-500/60 bg-amber-500/10 text-foreground hover:border-amber-500 hover:bg-amber-500/18"
                  : "cursor-pointer border-input bg-card text-foreground hover:border-primary/70 hover:bg-primary/8"
      )}
    >
      {isReserved && (
        <span className="pointer-events-none absolute left-1 top-1 flex items-center">
          <Clock className="h-3 w-3 text-warning" />
        </span>
      )}

      {isFrontRow && !isUnavailable && (
        <span className="pointer-events-none absolute left-1 top-1 flex items-center">
          <Sparkles
            className={cn(
              "h-2.5 w-2.5",
              isSelected
                ? "fill-primary-foreground/60 text-primary-foreground"
                : "fill-amber-500 text-warning"
            )}
          />
        </span>
      )}

      {isWindow && !isUnavailable && (
        <span
          className={cn(
            "pointer-events-none absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full",
            isSelected ? "bg-primary-foreground" : "bg-primary"
          )}
        />
      )}

      <span className="leading-none font-bold">{seatNumber}</span>
      <span
        className={cn(
          "mt-1 text-[11px] leading-none font-medium tabular-nums",
          isSelected
            ? "text-primary-foreground/90"
            : isBooked
              ? "text-muted-foreground no-underline"
              : "text-muted-foreground"
        )}
      >
        ₹{pricing.price}
      </span>
    </button>
  )
})
