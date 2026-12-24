import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import axios from "axios"
import { io } from "socket.io-client"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import {
  AlertCircle,
  Armchair,
  Bus,
  Check,
  Clock,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react"
import { toast } from "sonner"

import { SeatButton } from "@/components/booking/seat-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/axios"
import { getSocketUrl } from "@/lib/env"
import { EASE_OUT, TAB_SPRING, prefersReducedMotion } from "@/lib/motion"
import type { Trip, TripSeat } from "@/lib/routes"
import {
  PLATFORM_GST_FEE_PER_SEAT,
  calculateCheckoutPriceBreakdown,
  resolveSeatPricing,
} from "@/lib/seat-pricing"
import { useAuthStore } from "@/stores/auth.store"
import { cn } from "@/lib/utils"

interface SeatsUpdatedPayload {
  tripId?: string
  seatIds?: string[]
  status?: TripSeat["status"]
}

export function BookingPage() {
  const { tripId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuthStore()
  const reduceMotion = prefersReducedMotion()

  const [selectedSeats, setSelectedSeats] = useState<string[]>([])
  const [step, setStep] = useState<"SEAT" | "PAYMENT">("SEAT")
  const [deck, setDeck] = useState<"ALL" | "LOWER" | "UPPER">("ALL")
  const [hoveredSeat, setHoveredSeat] = useState<number | null>(null)
  const stepRef = useRef<"SEAT" | "PAYMENT">(step)
  const isSubmittingRef = useRef(false)

  useEffect(() => {
    stepRef.current = step
  }, [step])

  useEffect(() => {
    isSubmittingRef.current = false
  }, [tripId])

  // If live updates remove the last selected seat during review, return to seat map
  useEffect(() => {
    if (isSubmittingRef.current) return
    if (step === "PAYMENT" && selectedSeats.length === 0) {
      setStep("SEAT")
      toast.warning(
        "Your selected seat is no longer available. Please choose another seat."
      )
    }
  }, [step, selectedSeats.length])

  const {
    data: trip,
    isLoading: tripLoading,
    isError: tripError,
    refetch: refetchTrip,
  } = useQuery<Trip>({
    queryKey: ["trip", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}`)
      return data
    },
    enabled: !!tripId,
  })

  const {
    data: seats,
    isLoading: seatsLoading,
    isError: seatsError,
    refetch: refetchSeats,
  } = useQuery<TripSeat[]>({
    queryKey: ["seats", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}/seats`)
      return data
    },
    enabled: !!tripId,
    placeholderData: (prev) => prev,
    staleTime: 5000,
  })

  // Real-time live seat updates via Socket.IO (rejoins on reconnect)
  useEffect(() => {
    if (!tripId) return
    const socket = io(getSocketUrl(), {
      reconnectionAttempts: 5,
      timeout: 10000,
    })

    const joinTrip = () => {
      socket.emit("trip:join", tripId)
    }

    socket.on("connect", joinTrip)
    if (socket.connected) joinTrip()

    socket.on("seats:updated", (data: SeatsUpdatedPayload) => {
      if (data && data.tripId === tripId && Array.isArray(data.seatIds) && data.status) {
        const updatedIds = data.seatIds
        const updatedStatus = data.status

        queryClient.setQueryData<TripSeat[]>(["seats", tripId], (oldSeats) => {
          if (!Array.isArray(oldSeats)) return oldSeats
          return oldSeats.map((s) =>
            updatedIds.includes(s.id) ? { ...s, status: updatedStatus } : s
          )
        })

        if (updatedStatus !== "AVAILABLE" && !isSubmittingRef.current) {
          setSelectedSeats((prev) => {
            const next = prev.filter((id) => !updatedIds.includes(id))
            if (
              next.length < prev.length &&
              !(next.length === 0 && stepRef.current === "PAYMENT")
            ) {
              toast.warning(
                "A seat you selected was just reserved by another traveler.",
                { id: "seat-taken" }
              )
            }
            return next
          })
        }
      }
    })

    return () => {
      socket.emit("trip:leave", tripId)
      socket.off("connect", joinTrip)
      socket.off("seats:updated")
      socket.disconnect()
    }
  }, [tripId, queryClient])

  const bookMutation = useMutation({
    mutationFn: async (seatIds: string[]) => {
      const { data } = await api.post("/bookings", { tripId, seatIds })
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
      toast.success("Seats reserved. You have 10 minutes to complete checkout.")
      navigate(`/payment?tripId=${tripId}`)
    },
    onError: (error) => {
      isSubmittingRef.current = false
      queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      const msg = axios.isAxiosError(error)
        ? (error.response?.data as { message?: string } | undefined)?.message
        : undefined
      toast.error(
        msg ||
          "Failed to hold seats. They may have been taken by another traveler."
      )
    },
  })

  // O(1) lookup maps for seat map & inspector
  const seatByNumber = useMemo(() => {
    const map = new Map<number, TripSeat>()
    if (Array.isArray(seats)) {
      for (const s of seats) {
        map.set(s.seatNumber, s)
      }
    }
    return map
  }, [seats])

  const seatById = useMemo(() => {
    const map = new Map<string, TripSeat>()
    if (Array.isArray(seats)) {
      for (const s of seats) {
        map.set(s.id, s)
      }
    }
    return map
  }, [seats])

  const selectedSeatSet = useMemo(() => new Set(selectedSeats), [selectedSeats])

  const selectedSeatObjects = useMemo(() => {
    const result: TripSeat[] = []
    for (const id of selectedSeats) {
      const seat = seatById.get(id)
      if (seat) result.push(seat)
    }
    return result
  }, [selectedSeats, seatById])

  const priceBreakdown = useMemo(() => {
    const prices = selectedSeatObjects.map(
      (s) => resolveSeatPricing(s, s.seatNumber).price
    )
    return calculateCheckoutPriceBreakdown(prices)
  }, [selectedSeatObjects])

  const handleToggleSeat = useCallback((seatId: string) => {
    setSelectedSeats((prev) =>
      prev.includes(seatId)
        ? prev.filter((id) => id !== seatId)
        : [...prev, seatId]
    )
  }, [])

  const handleInspectSeat = useCallback((seatNumber: number | null) => {
    setHoveredSeat(seatNumber)
  }, [])

  const isTripInactive =
    trip?.status === "COMPLETED" || trip?.status === "CANCELLED"

  const handleBook = () => {
    if (isTripInactive) return
    if (!user) {
      toast.error("Please log in to complete your booking")
      navigate(`/login?redirect=${encodeURIComponent(`/booking/${tripId}`)}`)
      return
    }
    if (
      selectedSeats.length === 0 ||
      bookMutation.isPending ||
      isSubmittingRef.current
    ) {
      return
    }
    isSubmittingRef.current = true
    bookMutation.mutate(selectedSeats)
  }

  if (tripLoading || seatsLoading) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Skeleton className="mb-6 h-10 w-64" />
        <div className="grid gap-6 md:grid-cols-3">
          <Skeleton className="h-[480px] rounded-2xl md:col-span-2" />
          <Skeleton className="h-80 rounded-2xl md:col-span-1" />
        </div>
      </div>
    )
  }

  if (tripError || seatsError) {
    return (
      <div className="container mx-auto max-w-md space-y-4 px-4 py-16 text-center">
        <AlertCircle className="mx-auto h-11 w-11 text-destructive-ink" />
        <h2 className="text-2xl font-bold">Unable to load seat map</h2>
        <p className="text-sm text-muted-foreground">
          We couldn&apos;t fetch live coach availability. Please try again.
        </p>
        <div className="flex justify-center gap-3">
          <Button
            onClick={() => {
              void refetchTrip()
              void refetchSeats()
            }}
            className="gap-2 rounded-xl"
          >
            <RotateCcw className="h-4 w-4" />
            Retry
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate("/search")}
            className="rounded-xl"
          >
            Return to search
          </Button>
        </div>
      </div>
    )
  }

  if (!trip) {
    return (
      <div className="container mx-auto max-w-md px-4 py-16 text-center">
        <AlertCircle className="mx-auto mb-4 h-11 w-11 text-destructive-ink" />
        <h2 className="mb-2 text-2xl font-bold">Trip not found</h2>
        <p className="mb-6 text-sm text-muted-foreground">
          The requested trip could not be loaded or is no longer scheduled.
        </p>
        <Button onClick={() => navigate("/search")} className="rounded-xl">
          Return to search
        </Button>
      </div>
    )
  }

  const rawCapacity = Number(trip.bus?.capacity)
  const seatsLength = Array.isArray(seats) ? seats.length : 0
  const capacity = Math.max(
    1,
    Number.isFinite(rawCapacity) && rawCapacity > 0
      ? rawCapacity
      : seatsLength > 0
        ? seatsLength
        : 40
  )
  const totalRows = Math.ceil(capacity / 4)
  const showDeckSwitcher = capacity > 20
  const effectiveDeck = showDeckSwitcher ? deck : "ALL"

  const visibleRowIndices =
    effectiveDeck === "LOWER"
      ? Array.from({ length: Math.min(5, totalRows) }, (_, i) => i)
      : effectiveDeck === "UPPER"
        ? Array.from({ length: Math.max(0, totalRows - 5) }, (_, i) => i + 5)
        : Array.from({ length: totalRows }, (_, i) => i)

  const deckOptions: { id: "ALL" | "LOWER" | "UPPER"; label: string }[] = [
    { id: "ALL", label: "All seats" },
    { id: "LOWER", label: "Lower (1–20)" },
    { id: "UPPER", label: `Upper (21–${capacity})` },
  ]

  const lastSelectedId =
    selectedSeats.length > 0 ? selectedSeats[selectedSeats.length - 1] : null
  const activeNum =
    hoveredSeat ?? (lastSelectedId ? seatById.get(lastSelectedId)?.seatNumber ?? null : null)
  const activeSeat = activeNum !== null ? seatByNumber.get(activeNum) : undefined

  const departureDate = trip.departureTime ? new Date(trip.departureTime) : null
  const arrivalDate = trip.arrivalTime ? new Date(trip.arrivalTime) : null

  return (
    <div className="container mx-auto max-w-5xl px-4 py-7 pb-28 sm:px-6 sm:pb-10">
      {/* Inactive Trip Banner */}
      {isTripInactive && (
        <div
          role="alert"
          className="mb-6 flex flex-col justify-between gap-3 rounded-2xl border border-destructive/35 bg-destructive/10 p-4 text-sm sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive-ink" />
            <div>
              <p className="font-semibold text-destructive-ink">
                This trip is{" "}
                {trip.status === "CANCELLED" ? "cancelled" : "completed"}
              </p>
              <p className="text-xs text-muted-foreground">
                Booking is closed for this departure. Choose another available
                coach.
              </p>
            </div>
          </div>
          <Link to="/search" className="shrink-0">
            <Button variant="outline" size="sm" className="rounded-xl">
              Browse available trips
            </Button>
          </Link>
        </div>
      )}

      {/* Header */}
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="shrink-0 border-primary/25 bg-primary/10 font-mono text-xs font-semibold text-primary-ink"
            >
              {trip.bus?.number || "Coach"}
            </Badge>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              2+2 semi-sleeper · {capacity} seats
            </span>
          </div>
          <h1 className="break-words text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {trip.route?.name || "Coach journey"}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
              step === "SEAT"
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-muted-foreground"
            )}
          >
            1. Select seats
          </div>
          <span className="text-muted-foreground" aria-hidden="true">
            →
          </span>
          <div
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
              step === "PAYMENT"
                ? "bg-primary text-primary-foreground"
                : "bg-secondary text-muted-foreground"
            )}
          >
            2. Review &amp; hold
          </div>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {/* Main Column */}
        <div className="space-y-6 md:col-span-2">
          <AnimatePresence mode="wait" initial={false}>
            {step === "SEAT" ? (
              <motion.div
                key="step-seat"
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.985)" }
                }
                animate={{ opacity: 1, transform: "scale(1)" }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.985)" }
                }
                transition={{ duration: 0.16, ease: EASE_OUT }}
              >
                <Card className="card-luxe overflow-hidden rounded-2xl">
                  <CardHeader className="border-b border-border bg-secondary/35 pb-4">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <CardTitle className="flex items-center gap-2 text-lg font-bold">
                          <Armchair className="h-5 w-5 shrink-0 text-primary-ink" />
                          Seat map
                        </CardTitle>
                        <CardDescription className="mt-1 text-xs sm:text-sm">
                          Pick your seats below. Checkout locks them for 10
                          minutes.
                        </CardDescription>
                      </div>

                      {showDeckSwitcher && (
                        <LayoutGroup id="booking-deck-group">
                          <div
                            role="tablist"
                            aria-label="Coach deck"
                            className="flex shrink-0 flex-wrap gap-0.5 self-start rounded-xl border border-border bg-secondary/70 p-1 sm:self-auto"
                          >
                            {deckOptions.map((option) => {
                              const isActive = effectiveDeck === option.id
                              return (
                                <button
                                  key={option.id}
                                  type="button"
                                  role="tab"
                                  aria-selected={isActive}
                                  onClick={() => setDeck(option.id)}
                                  className={cn(
                                    "btn-tactile relative whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                                    isActive
                                      ? "text-foreground"
                                      : "text-muted-foreground hover:text-foreground"
                                  )}
                                >
                                  {isActive && (
                                    <motion.span
                                      layoutId="booking-deck-pill"
                                      transition={TAB_SPRING}
                                      className="absolute inset-0 rounded-lg border border-border bg-card shadow-2xs"
                                    />
                                  )}
                                  <span className="relative z-10 tabular-nums">
                                    {option.label}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </LayoutGroup>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-5 pt-5">
                    {/* Legend */}
                    <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-border bg-secondary/35 px-3 py-2.5 text-xs font-medium text-foreground sm:gap-4">
                      <div className="flex items-center gap-1.5">
                        <span className="h-4 w-4 rounded border border-input bg-card" />
                        <span>Available</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="flex h-4 w-4 items-center justify-center rounded bg-primary text-primary-foreground">
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                        <span>Selected</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="flex h-4 w-4 items-center justify-center rounded border border-amber-500/50 bg-amber-500/15">
                          <Clock className="h-2.5 w-2.5 text-warning" />
                        </span>
                        <span>Held</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="h-4 w-4 rounded border border-border bg-muted" />
                        <span>Booked</span>
                      </div>
                    </div>

                    {/* Seat Inspector (no clipping) */}
                    <div
                      aria-live="polite"
                      className="mx-auto flex min-h-[76px] max-w-md items-center rounded-xl border border-border bg-card px-4 py-3 shadow-2xs"
                    >
                      {activeNum === null ? (
                        <div className="flex w-full items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                          <Armchair className="h-4 w-4 shrink-0 text-primary-ink" />
                          <span>
                            Hover, focus, or tap a seat to inspect tier and fare
                          </span>
                        </div>
                      ) : (
                        (() => {
                          const isBooked = activeSeat?.status === "BOOKED"
                          const isReserved = activeSeat?.status === "RESERVED"
                          const isSelected = Boolean(
                            activeSeat && selectedSeatSet.has(activeSeat.id)
                          )
                          const pricing = resolveSeatPricing(
                            activeSeat,
                            activeNum
                          )

                          return (
                            <div className="flex w-full items-center justify-between gap-3">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                                    Seat {activeNum}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className="border-primary/25 bg-primary/10 text-xs font-medium text-primary-ink"
                                  >
                                    {pricing.name}
                                  </Badge>
                                  {isBooked ? (
                                    <Badge
                                      variant="outline"
                                      className="border-destructive/30 bg-destructive/10 text-xs text-destructive-ink"
                                    >
                                      Booked
                                    </Badge>
                                  ) : isReserved ? (
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/35 bg-amber-500/12 text-xs text-warning"
                                    >
                                      Held
                                    </Badge>
                                  ) : isSelected ? (
                                    <Badge className="text-xs">Selected</Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="border-emerald-500/30 bg-emerald-500/10 text-xs text-success"
                                    >
                                      Available
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-xs leading-snug text-muted-foreground">
                                  {pricing.perks.join(" · ")}
                                </p>
                              </div>
                              <div className="shrink-0 border-l border-border pl-3 text-right">
                                <span className="block text-xs text-muted-foreground">
                                  Fare
                                </span>
                                <div className="font-mono text-lg font-extrabold tabular-nums text-primary-ink">
                                  ₹{pricing.price}
                                </div>
                              </div>
                            </div>
                          )
                        })()
                      )}
                    </div>

                    {/* 2+2 Coach Chassis (overflow-x-auto guarded for 320px phones) */}
                    {Array.isArray(seats) && seats.length === 0 ? (
                      <div className="mx-auto max-w-md space-y-2 rounded-2xl border border-dashed border-border bg-secondary/20 p-8 text-center">
                        <Armchair className="mx-auto h-8 w-8 text-muted-foreground" />
                        <p className="text-sm font-semibold">
                          No seat inventory configured for this trip
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Select another departure or try refreshing.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto pb-1">
                        <div className="mx-auto min-w-[292px] max-w-md rounded-2xl border border-border bg-secondary/20 p-4 sm:p-6">
                          <div className="mb-5 flex items-center justify-between border-b border-border pb-3 text-xs font-medium text-muted-foreground">
                            <span className="flex items-center gap-1.5">
                              <Bus className="h-4 w-4 text-primary-ink" />
                              Front of coach
                            </span>
                            <span
                              aria-hidden="true"
                              className="relative flex h-7 w-7 items-center justify-center rounded-full border-2 border-muted-foreground/60"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/70" />
                              <span className="absolute h-px w-full bg-muted-foreground/50" />
                              <span className="absolute h-full w-px bg-muted-foreground/50" />
                            </span>
                          </div>

                          <div className="space-y-2.5 sm:space-y-3">
                            {visibleRowIndices.map((rowIndex) => {
                              const seatStart = rowIndex * 4 + 1
                              const leftSeats = [seatStart, seatStart + 1]
                              const rightSeats = [seatStart + 2, seatStart + 3]

                              return (
                                <div
                                  key={rowIndex}
                                  className="flex items-center justify-between gap-2 sm:gap-3"
                                >
                                  <div className="flex items-center gap-1.5 sm:gap-2">
                                    {leftSeats.map((num) =>
                                      num <= capacity ? (
                                        <SeatButton
                                          key={num}
                                          seatNumber={num}
                                          seat={seatByNumber.get(num)}
                                          isSelected={Boolean(
                                            seatByNumber.get(num) &&
                                              selectedSeatSet.has(
                                                seatByNumber.get(num)!.id
                                              )
                                          )}
                                          isTripInactive={isTripInactive}
                                          onToggle={handleToggleSeat}
                                          onInspect={handleInspectSeat}
                                        />
                                      ) : (
                                        <div
                                          key={num}
                                          className="h-15 w-[52px] shrink-0 sm:w-[58px]"
                                          aria-hidden="true"
                                        />
                                      )
                                    )}
                                  </div>

                                  <div
                                    className="flex flex-1 items-center justify-center"
                                    aria-hidden="true"
                                  >
                                    <div className="h-6 border-r border-dashed border-border" />
                                  </div>

                                  <div className="flex items-center gap-1.5 sm:gap-2">
                                    {rightSeats.map((num) =>
                                      num <= capacity ? (
                                        <SeatButton
                                          key={num}
                                          seatNumber={num}
                                          seat={seatByNumber.get(num)}
                                          isSelected={Boolean(
                                            seatByNumber.get(num) &&
                                              selectedSeatSet.has(
                                                seatByNumber.get(num)!.id
                                              )
                                          )}
                                          isTripInactive={isTripInactive}
                                          onToggle={handleToggleSeat}
                                          onInspect={handleInspectSeat}
                                        />
                                      ) : (
                                        <div
                                          key={num}
                                          className="h-15 w-[52px] shrink-0 sm:w-[58px]"
                                          aria-hidden="true"
                                        />
                                      )
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>

                          <div className="mt-6 border-t border-dashed border-border pt-3 text-center text-xs font-medium text-muted-foreground">
                            Rear of coach
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>

                  <CardFooter className="flex-col justify-between gap-3 border-t border-border bg-secondary/20 p-5 sm:flex-row">
                    <div className="text-sm tabular-nums">
                      {selectedSeats.length > 0 ? (
                        <div>
                          <span className="font-semibold text-foreground">
                            {selectedSeats.length} seat
                            {selectedSeats.length > 1 ? "s" : ""} selected ·{" "}
                            <span className="font-mono text-primary-ink">
                              ₹{priceBreakdown.totalPayable}
                            </span>
                          </span>
                          <span className="block font-mono text-xs text-muted-foreground">
                            ₹{priceBreakdown.seatSubtotal} seats + ₹
                            {priceBreakdown.platformAndGstFee} platform &amp; GST
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">
                          No seats selected yet
                        </span>
                      )}
                    </div>
                    <Button
                      size="lg"
                      disabled={selectedSeats.length === 0 || isTripInactive}
                      onClick={() => setStep("PAYMENT")}
                      className="w-full rounded-xl font-semibold sm:w-auto"
                    >
                      Continue to review →
                    </Button>
                  </CardFooter>
                </Card>
              </motion.div>
            ) : (
              <motion.div
                key="step-payment"
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.985)" }
                }
                animate={{ opacity: 1, transform: "scale(1)" }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, transform: "scale(0.985)" }
                }
                transition={{ duration: 0.16, ease: EASE_OUT }}
              >
                <Card className="card-luxe overflow-hidden rounded-2xl">
                  <CardHeader className="border-b border-border bg-secondary/35 pb-4">
                    <CardTitle className="flex items-center gap-2 text-lg font-bold">
                      <ShieldCheck className="h-5 w-5 shrink-0 text-success" />
                      Checkout preview
                    </CardTitle>
                    <CardDescription className="text-xs sm:text-sm">
                      Confirm your seats and fare breakdown before placing a
                      10-minute reservation hold.
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="space-y-5 pt-5">
                    <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-foreground">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      <div>
                        <p className="font-semibold">
                          Exclusive 10-minute seat hold
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Reserving locks these seats solely for your account
                          while you finish payment.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-4 rounded-xl border border-border bg-card p-5">
                      <div className="border-b border-border pb-2 text-xs font-semibold text-muted-foreground">
                        Payment breakdown
                      </div>
                      <div className="space-y-2.5 text-sm">
                        {selectedSeatObjects.map((s) => {
                          const pricing = resolveSeatPricing(s, s.seatNumber)
                          const isFront = s.seatNumber >= 1 && s.seatNumber <= 8
                          return (
                            <div
                              key={s.id}
                              className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0"
                            >
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold tabular-nums text-foreground">
                                  Seat {s.seatNumber}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "text-xs font-medium",
                                    isFront
                                      ? "border-amber-500/40 bg-amber-500/10 text-warning"
                                      : "border-border bg-secondary/50 text-muted-foreground"
                                  )}
                                >
                                  {pricing.name}
                                </Badge>
                              </div>
                              <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
                                ₹{pricing.price}
                              </span>
                            </div>
                          )
                        })}

                        <div className="space-y-2 border-t border-border pt-3 text-xs sm:text-sm">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span>Seat subtotal</span>
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              ₹{priceBreakdown.seatSubtotal}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-muted-foreground">
                            <span>
                              Platform &amp; GST (₹{PLATFORM_GST_FEE_PER_SEAT} ×{" "}
                              {priceBreakdown.seatCount})
                            </span>
                            <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
                              ₹{priceBreakdown.platformAndGstFee}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-4">
                        <div>
                          <div className="text-xs text-muted-foreground">
                            Total payable
                          </div>
                          <div className="mt-0.5 font-mono text-3xl font-extrabold tabular-nums text-primary-ink">
                            ₹{priceBreakdown.totalPayable}
                          </div>
                        </div>
                        <Badge variant="outline" className="shrink-0 text-xs">
                          Test payment mode
                        </Badge>
                      </div>
                    </div>
                  </CardContent>

                  <CardFooter className="flex-col-reverse justify-between gap-3 border-t border-border bg-secondary/20 p-5 sm:flex-row">
                    <Button
                      variant="ghost"
                      onClick={() => setStep("SEAT")}
                      className="w-full rounded-xl sm:w-auto"
                    >
                      ← Back to seats
                    </Button>
                    <Button
                      size="lg"
                      onClick={handleBook}
                      disabled={bookMutation.isPending || isTripInactive}
                      className="w-full rounded-xl px-6 font-semibold sm:w-auto"
                    >
                      {bookMutation.isPending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Check className="mr-2 h-4 w-4 stroke-[3]" />
                      )}
                      Reserve seats &amp; pay
                    </Button>
                  </CardFooter>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Sidebar Summary */}
        <aside className="md:col-span-1">
          <Card className="card-luxe overflow-hidden rounded-2xl md:sticky md:top-[76px]">
            <CardHeader className="border-b border-border bg-secondary/35 pb-3.5">
              <CardTitle className="text-base font-bold">Trip summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              <div>
                <div className="text-xs font-medium text-muted-foreground">
                  Route
                </div>
                <div className="mt-0.5 break-words text-sm font-bold text-foreground">
                  {trip.route?.name || "Express route"}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-secondary/35 p-3">
                <div>
                  <div className="text-xs text-muted-foreground">Departure</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                    {departureDate && !Number.isNaN(departureDate.getTime())
                      ? departureDate.toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "TBA"}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {departureDate && !Number.isNaN(departureDate.getTime())
                      ? departureDate.toLocaleDateString([], {
                          month: "short",
                          day: "numeric",
                        })
                      : ""}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Arrival</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                    {arrivalDate && !Number.isNaN(arrivalDate.getTime())
                      ? arrivalDate.toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "TBA"}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {arrivalDate && !Number.isNaN(arrivalDate.getTime())
                      ? arrivalDate.toLocaleDateString([], {
                          month: "short",
                          day: "numeric",
                        })
                      : ""}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-border pt-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="shrink-0 text-xs text-muted-foreground">
                    Selected seats
                  </span>
                  <div className="text-right">
                    {selectedSeatObjects.length > 0 ? (
                      <div className="flex flex-col items-end gap-1">
                        {selectedSeatObjects.map((s) => {
                          const pricing = resolveSeatPricing(s, s.seatNumber)
                          return (
                            <div key={s.id} className="font-mono text-xs tabular-nums">
                              <span className="font-bold text-foreground">
                                {s.seatNumber}
                              </span>
                              <span className="ml-1.5 text-muted-foreground">
                                ₹{pricing.price}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-foreground">
                        None
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Coach</span>
                  <span className="rounded bg-secondary px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                    {trip.bus?.number || "TBA"}
                  </span>
                </div>

                {priceBreakdown.seatCount > 0 && (
                  <div className="space-y-1.5 border-t border-dashed border-border pt-2.5 text-xs">
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Subtotal</span>
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        ₹{priceBreakdown.seatSubtotal}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span>
                        Platform &amp; GST ({priceBreakdown.seatCount}×)
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        ₹{priceBreakdown.platformAndGstFee}
                      </span>
                    </div>
                  </div>
                )}

                <div className="mt-2 flex items-center justify-between border-t border-border pt-3 text-sm font-bold">
                  <span>Total payable</span>
                  <span className="font-mono text-xl font-extrabold tabular-nums text-primary-ink">
                    ₹{priceBreakdown.totalPayable}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Bar (ChatbotWidget shifts above this on /booking/*) */}
      <AnimatePresence>
        {step === "SEAT" && selectedSeats.length > 0 && !isTripInactive && (
          <motion.div
            key="mobile-sticky-bar"
            data-sticky-bar="booking"
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "translateY(16px)" }
            }
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, transform: "translateY(16px)" }
            }
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="safe-pb fixed bottom-0 left-0 right-0 z-40 flex items-center justify-between gap-3 border-t border-border bg-card/95 px-4 pt-3 shadow-xl backdrop-blur-md sm:hidden"
          >
            <div className="min-w-0">
              <span className="block truncate text-xs text-muted-foreground tabular-nums">
                {selectedSeats.length} seat
                {selectedSeats.length > 1 ? "s" : ""} · incl. ₹
                {priceBreakdown.platformAndGstFee} GST
              </span>
              <div className="font-mono text-lg font-extrabold leading-tight tabular-nums text-primary-ink">
                ₹{priceBreakdown.totalPayable}
              </div>
            </div>
            <Button
              onClick={() => setStep("PAYMENT")}
              className="shrink-0 rounded-xl font-semibold"
            >
              Continue →
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
