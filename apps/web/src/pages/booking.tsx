import { useState, useEffect, useMemo } from "react"
import { useParams, useNavigate } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { io } from "socket.io-client"
import { motion, AnimatePresence, useReducedMotion } from "motion/react"
import {
  Check,
  ShieldCheck,
  Loader2,
  Armchair,
  Bus,
  Sparkles,
  AlertCircle,
  Clock,
  RotateCcw,
} from "lucide-react"
import { toast } from "sonner"

import { api } from "@/lib/axios"
import { getSocketUrl } from "@/lib/socket"
import {
  resolveSeatPricing,
  calculateCheckoutPriceBreakdown,
  PLATFORM_GST_FEE_PER_SEAT,
} from "@/lib/seat-pricing"
import { useAuthStore } from "@/stores/auth.store"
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
import { Badge } from "@/components/ui/badge"

const EASE_OUT = [0.23, 1, 0.32, 1] as const

export function BookingPage() {
  const { tripId } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuthStore()
  const prefersReducedMotion = useReducedMotion()

  const [selectedSeats, setSelectedSeats] = useState<string[]>([])
  const [step, setStep] = useState<"SEAT" | "PAYMENT">("SEAT")
  const [deck, setDeck] = useState<"ALL" | "LOWER" | "UPPER">("ALL")
  const [hoveredSeat, setHoveredSeat] = useState<number | null>(null)

  const {
    data: trip,
    isLoading: tripLoading,
    isError: tripError,
    refetch: refetchTrip,
  } = useQuery({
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
  } = useQuery({
    queryKey: ["seats", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}/seats`)
      return data
    },
    enabled: !!tripId,
    placeholderData: (prev) => prev,
    staleTime: 5000,
  })

  // Real-time live seat updates via Socket.io
  useEffect(() => {
    if (!tripId) return
    const socket = io(getSocketUrl())

    socket.emit("trip:join", tripId)

    socket.on("seats:updated", (data: any) => {
      if (data && data.tripId === tripId) {
        queryClient.setQueryData(["seats", tripId], (oldSeats: any) => {
          if (!Array.isArray(oldSeats)) return oldSeats
          return oldSeats.map((s: any) =>
            data.seatIds?.includes(s.id) ? { ...s, status: data.status } : s
          )
        })

        if (data.status && data.status !== "AVAILABLE" && Array.isArray(data.seatIds)) {
          setSelectedSeats((prev) => {
            const next = prev.filter((id) => !data.seatIds.includes(id))
            if (next.length < prev.length) {
              toast.warning("A seat you selected was just reserved by another traveler.")
            }
            return next
          })
        }
      }
    })

    return () => {
      socket.emit("trip:leave", tripId)
      socket.off("seats:updated")
      socket.disconnect()
    }
  }, [tripId, queryClient])

  const bookMutation = useMutation({
    mutationFn: async (seatIds: string[]) => {
      const { data } = await api.post("/bookings", {
        tripId,
        seatIds,
      })
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      queryClient.invalidateQueries({ queryKey: ["my-bookings"] })
      toast.success("Seats reserved! You have 10 minutes to complete checkout.")
      navigate(`/payment?tripId=${tripId}`)
    },
    onError: (error: any) => {
      queryClient.invalidateQueries({ queryKey: ["seats", tripId] })
      const errorMsg =
        error.response?.data?.message ||
        "Failed to hold seats. They may have been taken by another traveler."
      toast.error(errorMsg)
    },
  })

  const handleBook = () => {
    if (!user) {
      toast.error("Please login to complete your booking")
      navigate(`/login?redirect=${encodeURIComponent(`/booking/${tripId}`)}`)
      return
    }
    if (selectedSeats.length === 0 || bookMutation.isPending) return

    bookMutation.mutate(selectedSeats)
  }

  const selectedSeatObjects = useMemo(() => {
    if (!Array.isArray(seats)) return []
    return selectedSeats
      .map((id) => seats.find((seat: any) => seat.id === id))
      .filter(Boolean)
  }, [seats, selectedSeats])

  const priceBreakdown = useMemo(() => {
    const prices = selectedSeatObjects.map((s: any) =>
      resolveSeatPricing(s, s.seatNumber).price
    )
    return calculateCheckoutPriceBreakdown(prices)
  }, [selectedSeatObjects])

  if (tripLoading || seatsLoading) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-5xl">
        <Skeleton className="h-10 w-64 mb-8" />
        <div className="grid md:grid-cols-3 gap-8">
          <Skeleton className="h-[480px] md:col-span-2 rounded-2xl" />
          <Skeleton className="h-80 md:col-span-1 rounded-2xl" />
        </div>
      </div>
    )
  }

  if (tripError || seatsError) {
    return (
      <div className="container mx-auto px-4 py-16 text-center max-w-md space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-2xl font-bold">Unable to Load Seat Map</h2>
        <p className="text-muted-foreground text-sm">
          We couldn&apos;t fetch live coach availability. Please try again.
        </p>
        <div className="flex justify-center gap-3">
          <Button
            onClick={() => {
              refetchTrip()
              refetchSeats()
            }}
            className="gap-2"
          >
            <RotateCcw className="w-4 h-4" /> Retry
          </Button>
          <Button variant="outline" onClick={() => navigate("/search")}>
            Return to Search
          </Button>
        </div>
      </div>
    )
  }

  if (!trip) {
    return (
      <div className="container mx-auto px-4 py-16 text-center max-w-md">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
        <h2 className="text-2xl font-bold mb-2">Trip Not Found</h2>
        <p className="text-muted-foreground mb-6">
          The requested trip could not be loaded or is no longer scheduled.
        </p>
        <Button onClick={() => navigate("/search")}>Return to Search</Button>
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
    { id: "ALL", label: "All Seats" },
    { id: "LOWER", label: "Lower Deck (1–20)" },
    { id: "UPPER", label: `Upper Deck (21–${capacity})` },
  ]

  const renderSeatButton = (num: number) => {
    const seat = Array.isArray(seats)
      ? seats.find((s: any) => s.seatNumber === num)
      : undefined
    const isBooked = seat?.status === "BOOKED"
    const isReserved = seat?.status === "RESERVED"
    const isUnavailable = !seat || isBooked || isReserved
    const isSelected = Boolean(seat && selectedSeats.includes(seat.id))
    const pricing = resolveSeatPricing(seat, num)
    const isFrontRow = num >= 1 && num <= 8
    const isWindow = num % 4 === 1 || num % 4 === 0

    return (
      <motion.button
        key={num}
        type="button"
        disabled={isUnavailable}
        aria-pressed={isSelected}
        aria-label={
          isBooked
            ? `Seat ${num}, booked`
            : isReserved
            ? `Seat ${num}, held in checkout`
            : `Seat ${num}, ${pricing.name}, ₹${pricing.price}${
                isSelected ? ", selected" : ""
              }`
        }
        whileTap={
          isUnavailable || prefersReducedMotion ? undefined : { scale: 0.93 }
        }
        transition={{ duration: 0.12 }}
        onMouseEnter={() => setHoveredSeat(num)}
        onMouseLeave={() =>
          setHoveredSeat((prev) => (prev === num ? null : prev))
        }
        title={
          isBooked
            ? `Seat ${num} (Confirmed Booked)`
            : isReserved
            ? `Seat ${num} • Held in Checkout (Hold Expires in ~10m)`
            : `Seat ${num} • ${pricing.name} (₹${pricing.price})`
        }
        onClick={() => {
          if (!seat || isUnavailable) return
          setSelectedSeats((prev) =>
            prev.includes(seat.id)
              ? prev.filter((id) => id !== seat.id)
              : [...prev, seat.id]
          )
        }}
        className={`
          relative w-11 h-14 rounded-t-xl rounded-b-md border-2 font-bold text-xs transition-colors duration-150 flex flex-col items-center justify-center select-none tabular-nums
          ${
            isBooked
              ? "bg-muted/60 text-muted-foreground/30 border-muted/50 cursor-not-allowed"
              : isReserved
              ? "bg-amber-500/15 border-amber-500/50 text-amber-600 dark:text-amber-400 cursor-not-allowed shadow-2xs"
              : isSelected
              ? "bg-primary text-primary-foreground border-primary shadow-md ring-2 ring-primary/40 cursor-pointer"
              : isFrontRow
              ? "border-amber-400/80 bg-amber-500/10 hover:border-amber-400 hover:bg-amber-500/20 text-foreground shadow-xs cursor-pointer"
              : "bg-background/90 hover:border-primary/80 hover:bg-primary/10 border-input text-foreground cursor-pointer shadow-2xs"
          }
        `}
      >
        {isReserved && (
          <span
            className="absolute top-1 left-1 flex items-center pointer-events-none"
            title="Hold Active"
          >
            <Clock className="w-2.5 h-2.5 text-amber-500 animate-pulse" />
          </span>
        )}

        {isFrontRow && !isUnavailable && (
          <span
            className="absolute top-1 left-1 flex items-center pointer-events-none"
            title="Premium Front"
          >
            <Sparkles
              className={`w-2.5 h-2.5 ${
                isSelected
                  ? "text-primary-foreground/90 fill-primary-foreground/50"
                  : "text-amber-500 fill-amber-500"
              }`}
            />
          </span>
        )}

        {isWindow && !isUnavailable && (
          <span
            className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full pointer-events-none ${
              isSelected ? "bg-white" : "bg-blue-500"
            }`}
            title="Window Seat"
          />
        )}

        <span className="leading-none">{num}</span>
        <span className="text-[9px] font-normal opacity-75 mt-0.5 tabular-nums">
          ₹{pricing.price}
        </span>
      </motion.button>
    )
  }

  const activeNum =
    hoveredSeat ||
    (selectedSeats.length > 0 && Array.isArray(seats)
      ? seats.find((s: any) => s.id === selectedSeats[selectedSeats.length - 1])
          ?.seatNumber
      : null)

  const departureDate = trip.departureTime ? new Date(trip.departureTime) : null
  const arrivalDate = trip.arrivalTime ? new Date(trip.arrivalTime) : null

  return (
    <div className="container mx-auto px-4 py-8 pb-28 sm:pb-10 max-w-5xl">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <Badge
              variant="outline"
              className="bg-primary/5 text-primary border-primary/20 shrink-0"
            >
              {trip.bus?.number || "Luxury Coach"}
            </Badge>
            <span className="text-sm text-muted-foreground font-medium tabular-nums">
              • 2+2 Semi-Sleeper • {capacity} Seats
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight break-words">
            {trip.route?.name || "Bus Journey"}
          </h1>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              step === "SEAT"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            1. Select Seats
          </div>
          <span className="text-muted-foreground">→</span>
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              step === "PAYMENT"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            2. Payment
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-8">
        {/* Main Content */}
        <div className="md:col-span-2 space-y-6">
          <AnimatePresence mode="wait" initial={false}>
            {step === "SEAT" ? (
              <motion.div
                key="step-seat"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.98 }
                }
                animate={{ opacity: 1, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.98 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
              >
                <Card className="border-2 shadow-sm">
                  <CardHeader className="border-b bg-muted/10 pb-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle className="text-xl flex items-center gap-2">
                          <Armchair className="w-5 h-5 text-primary shrink-0" />{" "}
                          Interactive Seat Selector
                        </CardTitle>
                        <CardDescription className="mt-1">
                          Choose your preferred seats. Selecting a seat places a
                          10-minute hold for your session.
                        </CardDescription>
                      </div>

                      {showDeckSwitcher && (
                        <div className="flex flex-wrap bg-muted/60 p-1 rounded-xl text-xs font-medium border gap-0.5 self-start sm:self-auto shrink-0">
                          {deckOptions.map((option) => {
                            const isActive = effectiveDeck === option.id
                            return (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => setDeck(option.id)}
                                className={`relative px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                                  isActive
                                    ? "text-foreground font-semibold"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId="booking-deck-pill"
                                    transition={
                                      prefersReducedMotion
                                        ? { duration: 0.01 }
                                        : {
                                            type: "spring",
                                            duration: 0.25,
                                            bounce: 0.12,
                                          }
                                    }
                                    className="absolute inset-0 rounded-lg bg-background shadow-xs border border-border/60"
                                  />
                                )}
                                <span className="relative z-10 tabular-nums">
                                  {option.label}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="pt-6">
                    {/* Expanded Seat Legend */}
                    <div className="flex flex-wrap justify-center items-center gap-3 sm:gap-4 mb-8 text-xs font-medium bg-muted/20 py-3 px-4 rounded-xl border">
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md border-2 border-input bg-background shadow-xs shrink-0" />
                        <span>Available</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md bg-primary text-primary-foreground flex items-center justify-center font-bold text-[10px] shadow-sm shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                        <span>Selected</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md border-2 border-amber-400 bg-amber-500/20 flex items-center justify-center shrink-0">
                          <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                        </div>
                        <span>Held in Checkout</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md bg-muted border border-muted-foreground/20 opacity-60 shrink-0" />
                        <span>Confirmed Booked</span>
                      </div>
                    </div>

                    {/* Interactive Seat Inspector Banner */}
                    <div className="max-w-md mx-auto mb-4 h-[76px] rounded-2xl border-2 overflow-hidden flex items-center bg-card shadow-xs">
                      <AnimatePresence mode="wait" initial={false}>
                        {!activeNum ? (
                          <motion.div
                            key="inspector-empty"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.14 }}
                            className="w-full h-full flex items-center justify-center gap-2 p-3 text-center text-xs text-muted-foreground bg-muted/20"
                          >
                            <Armchair className="w-4 h-4 text-primary shrink-0" />
                            <span>
                              Hover or tap any seat to inspect pricing, legroom,
                              and perks
                            </span>
                          </motion.div>
                        ) : (
                          (() => {
                            const activeSeat = Array.isArray(seats)
                              ? seats.find(
                                  (s: any) => s.seatNumber === activeNum
                                )
                              : undefined
                            const isBooked = activeSeat?.status === "BOOKED"
                            const isReserved =
                              activeSeat?.status === "RESERVED"
                            const isSelected = Boolean(
                              activeSeat &&
                                selectedSeats.includes(activeSeat.id)
                            )
                            const pricing = resolveSeatPricing(
                              activeSeat,
                              activeNum
                            )

                            return (
                              <motion.div
                                key={`inspector-seat-${activeNum}`}
                                initial={
                                  prefersReducedMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, scale: 0.97 }
                                }
                                animate={{ opacity: 1, scale: 1 }}
                                exit={
                                  prefersReducedMotion
                                    ? { opacity: 0 }
                                    : { opacity: 0, scale: 0.97 }
                                }
                                transition={{ duration: 0.15, ease: EASE_OUT }}
                                className="w-full h-full p-3.5 flex items-center justify-between border-primary/30"
                              >
                                <div className="min-w-0 flex-1 pr-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-extrabold text-sm text-foreground shrink-0 tabular-nums">
                                      Seat {activeNum}
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] font-semibold bg-primary/10 text-primary border-primary/20 shrink-0"
                                    >
                                      {pricing.name}
                                    </Badge>
                                    {isBooked ? (
                                      <Badge
                                        variant="destructive"
                                        className="text-[9px] shrink-0"
                                      >
                                        Booked
                                      </Badge>
                                    ) : isReserved ? (
                                      <Badge
                                        variant="outline"
                                        className="text-[9px] text-amber-600 bg-amber-500/10 border-amber-500/30 flex items-center gap-1 shrink-0"
                                      >
                                        <Clock className="w-2.5 h-2.5" /> Held
                                        in Checkout
                                      </Badge>
                                    ) : isSelected ? (
                                      <Badge
                                        variant="default"
                                        className="text-[9px] bg-primary shrink-0"
                                      >
                                        Selected
                                      </Badge>
                                    ) : (
                                      <Badge
                                        variant="outline"
                                        className="text-[9px] text-emerald-600 bg-emerald-500/10 border-emerald-500/20 shrink-0"
                                      >
                                        Available
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-muted-foreground mt-1 truncate">
                                    {pricing.perks.join(" • ")}
                                  </div>
                                </div>
                                <div className="text-right pl-3 border-l shrink-0">
                                  <span className="text-[10px] text-muted-foreground block">
                                    Fare
                                  </span>
                                  <div className="text-lg font-black text-primary leading-tight tabular-nums">
                                    ₹{pricing.price}
                                  </div>
                                </div>
                              </motion.div>
                            )
                          })()
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Realistic Bus Chassis */}
                    {Array.isArray(seats) && seats.length === 0 ? (
                      <div className="max-w-md mx-auto bg-card border-2 border-dashed rounded-3xl p-8 text-center space-y-2">
                        <Armchair className="w-8 h-8 text-muted-foreground mx-auto" />
                        <p className="text-sm font-semibold">
                          No seat inventory configured for this trip
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Please select another departure or try refreshing.
                        </p>
                      </div>
                    ) : (
                      <div className="max-w-md mx-auto bg-card border-2 border-border/80 rounded-4xl p-6 sm:p-8 pb-10 relative shadow-inner">
                        {/* Driver Cab Header */}
                        <div className="flex items-center justify-between border-b pb-4 mb-6 px-2 text-muted-foreground">
                          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
                            <Bus className="w-4 h-4 text-primary" /> Front of
                            Bus
                          </div>
                          <div className="relative w-8 h-8 rounded-full border-3 border-muted-foreground/60 flex items-center justify-center shadow-xs">
                            <div className="w-2 h-2 rounded-full bg-muted-foreground/80" />
                            <div className="absolute w-full h-0.5 bg-muted-foreground/50" />
                            <div className="absolute h-full w-0.5 bg-muted-foreground/50" />
                          </div>
                        </div>

                        {/* Dynamic 2 + 2 Layout Grid */}
                        <div className="space-y-3.5">
                          {visibleRowIndices.map((rowIndex) => {
                            const seatStart = rowIndex * 4 + 1
                            const leftSeats = [seatStart, seatStart + 1]
                            const rightSeats = [seatStart + 2, seatStart + 3]

                            return (
                              <div
                                key={rowIndex}
                                className="flex items-center justify-between gap-2 sm:gap-4 px-2"
                              >
                                <div className="flex items-center gap-2 sm:gap-3">
                                  {leftSeats.map((num) =>
                                    num <= capacity ? (
                                      renderSeatButton(num)
                                    ) : (
                                      <div
                                        key={num}
                                        className="w-11 h-14 shrink-0"
                                        aria-hidden="true"
                                      />
                                    )
                                  )}
                                </div>

                                <div className="flex-1 flex items-center justify-center">
                                  <div className="h-6 w-0.5 border-r border-dashed border-muted-foreground/20" />
                                </div>

                                <div className="flex items-center gap-2 sm:gap-3">
                                  {rightSeats.map((num) =>
                                    num <= capacity ? (
                                      renderSeatButton(num)
                                    ) : (
                                      <div
                                        key={num}
                                        className="w-11 h-14 shrink-0"
                                        aria-hidden="true"
                                      />
                                    )
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>

                        <div className="mt-8 pt-4 border-t border-dashed flex justify-center text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                          Rear of Coach
                        </div>
                      </div>
                    )}
                  </CardContent>

                  <CardFooter className="flex-col sm:flex-row justify-between gap-3 border-t bg-muted/5 p-6">
                    <div className="text-sm tabular-nums">
                      {selectedSeats.length > 0 ? (
                        <div>
                          <span className="font-semibold text-foreground">
                            {selectedSeats.length} seat
                            {selectedSeats.length > 1 ? "s" : ""} selected (₹
                            {priceBreakdown.totalPayable})
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
                            ₹{priceBreakdown.seatSubtotal} seats + ₹
                            {priceBreakdown.platformAndGstFee} Platform &amp;
                            GST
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
                      disabled={selectedSeats.length === 0}
                      onClick={() => setStep("PAYMENT")}
                      className="font-semibold w-full sm:w-auto"
                    >
                      Continue to Payment →
                    </Button>
                  </CardFooter>
                </Card>
              </motion.div>
            ) : (
              <motion.div
                key="step-payment"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.98 }
                }
                animate={{ opacity: 1, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.98 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
              >
                <Card className="border-2 shadow-sm">
                  <CardHeader className="border-b bg-muted/10 pb-4">
                    <CardTitle className="text-xl flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />{" "}
                      Secure Checkout Preview
                    </CardTitle>
                    <CardDescription>
                      Confirm your selected seats and transparent fare breakdown
                      before placing a 10-minute reservation hold.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6 pt-6">
                    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-start space-x-3 text-emerald-950 dark:text-emerald-200">
                      <Sparkles className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="text-sm">
                        <p className="font-semibold">
                          Instant Anti-Concurrency Seat Hold
                        </p>
                        <p className="opacity-90 mt-0.5">
                          Clicking proceed guarantees your selected seats are
                          held exclusively for you for 10 minutes.
                        </p>
                      </div>
                    </div>

                    <div className="border rounded-2xl p-5 sm:p-6 bg-card space-y-4">
                      <div className="text-sm font-semibold uppercase tracking-wider text-muted-foreground border-b pb-2">
                        Payment Breakdown
                      </div>
                      <div className="space-y-3 text-sm">
                        {selectedSeatObjects.map((s: any) => {
                          const pricing = resolveSeatPricing(s, s.seatNumber)
                          const isFront = s.seatNumber >= 1 && s.seatNumber <= 8
                          return (
                            <div
                              key={s.id}
                              className="flex justify-between items-center py-1 border-b border-muted/50 last:border-0 gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <span className="font-medium text-foreground tabular-nums">
                                  Seat {s.seatNumber}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 font-medium ${
                                    isFront
                                      ? "border-amber-400/80 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                                      : "border-muted-foreground/30 bg-muted/40 text-muted-foreground"
                                  }`}
                                >
                                  {pricing.name}
                                </Badge>
                              </div>
                              <span className="font-semibold text-foreground tabular-nums shrink-0">
                                ₹{pricing.price}
                              </span>
                            </div>
                          )
                        })}

                        <div className="pt-2 border-t border-border/60 space-y-2 text-xs sm:text-sm">
                          <div className="flex justify-between items-center text-muted-foreground">
                            <span>Seat Subtotal</span>
                            <span className="font-semibold text-foreground tabular-nums">
                              ₹{priceBreakdown.seatSubtotal}
                            </span>
                          </div>
                          <div className="flex justify-between items-center text-muted-foreground">
                            <span>
                              Platform Fee &amp; Statutory GST (₹
                              {PLATFORM_GST_FEE_PER_SEAT} ×{" "}
                              {priceBreakdown.seatCount})
                            </span>
                            <span className="font-semibold text-foreground tabular-nums">
                              ₹{priceBreakdown.platformAndGstFee}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="border-t pt-4 flex justify-between items-baseline gap-3">
                        <div>
                          <div className="text-xs text-muted-foreground">
                            Total Payable (Matches Tax Receipt)
                          </div>
                          <div className="text-3xl font-black text-primary mt-1 tabular-nums">
                            ₹{priceBreakdown.totalPayable}
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className="bg-muted font-medium shrink-0"
                        >
                          Test Payment Mode
                        </Badge>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter className="flex-col-reverse sm:flex-row justify-between gap-3 border-t bg-muted/5 p-6">
                    <Button
                      variant="ghost"
                      onClick={() => setStep("SEAT")}
                      className="w-full sm:w-auto"
                    >
                      ← Back to Seats
                    </Button>
                    <Button
                      size="lg"
                      onClick={handleBook}
                      disabled={bookMutation.isPending}
                      className="font-bold px-8 w-full sm:w-auto"
                    >
                      {bookMutation.isPending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Check className="mr-2 h-4 w-4 stroke-[3]" />
                      )}
                      Reserve Seats &amp; Proceed to Pay
                    </Button>
                  </CardFooter>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Sidebar Summary */}
        <div className="md:col-span-1">
          <Card className="sticky top-24 border-2 shadow-sm overflow-hidden">
            <CardHeader className="bg-muted/20 border-b pb-4">
              <CardTitle className="text-lg">Trip Summary</CardTitle>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
              <div>
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Route
                </div>
                <div className="font-bold text-base mt-0.5 break-words">
                  {trip.route?.name || "Express Route"}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-muted/20 p-3 rounded-xl border">
                <div>
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                    Departure
                  </div>
                  <div className="font-bold text-sm text-foreground mt-0.5 tabular-nums">
                    {departureDate && !Number.isNaN(departureDate.getTime())
                      ? departureDate.toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "TBA"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {departureDate && !Number.isNaN(departureDate.getTime())
                      ? departureDate.toLocaleDateString([], {
                          month: "short",
                          day: "numeric",
                        })
                      : ""}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase">
                    Arrival
                  </div>
                  <div className="font-bold text-sm text-foreground mt-0.5 tabular-nums">
                    {arrivalDate && !Number.isNaN(arrivalDate.getTime())
                      ? arrivalDate.toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "TBA"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {arrivalDate && !Number.isNaN(arrivalDate.getTime())
                      ? arrivalDate.toLocaleDateString([], {
                          month: "short",
                          day: "numeric",
                        })
                      : ""}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t space-y-2 text-sm">
                <div className="flex justify-between items-start gap-2">
                  <span className="text-muted-foreground shrink-0">
                    Selected Seats
                  </span>
                  <div className="text-right">
                    {selectedSeatObjects.length > 0 ? (
                      <div className="flex flex-col items-end gap-1">
                        {selectedSeatObjects.map((s: any) => {
                          const pricing = resolveSeatPricing(s, s.seatNumber)
                          return (
                            <div key={s.id} className="text-xs tabular-nums">
                              <span className="font-bold text-foreground">
                                Seat {s.seatNumber}
                              </span>
                              <span className="text-muted-foreground ml-1.5">
                                (₹{pricing.price})
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <span className="font-bold">None</span>
                    )}
                  </div>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Bus Number</span>
                  <span className="font-semibold text-xs bg-muted px-2 py-0.5 rounded">
                    {trip.bus?.number || "Coach"}
                  </span>
                </div>

                {priceBreakdown.seatCount > 0 && (
                  <div className="pt-2 border-t border-dashed space-y-1.5 text-xs">
                    <div className="flex justify-between items-center text-muted-foreground">
                      <span>Seat Subtotal</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        ₹{priceBreakdown.seatSubtotal}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-muted-foreground">
                      <span>
                        Platform &amp; GST (₹{PLATFORM_GST_FEE_PER_SEAT} ×{" "}
                        {priceBreakdown.seatCount})
                      </span>
                      <span className="font-semibold text-foreground tabular-nums">
                        ₹{priceBreakdown.platformAndGstFee}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex justify-between items-center font-extrabold text-base pt-3 border-t mt-3">
                  <span>Total Payable</span>
                  <span className="text-primary text-xl tabular-nums">
                    ₹{priceBreakdown.totalPayable}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Mobile Sticky Bottom Bar */}
      <AnimatePresence>
        {step === "SEAT" && selectedSeats.length > 0 && (
          <motion.div
            key="mobile-sticky-bar"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 20 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 20 }
            }
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur-md border-t p-3.5 px-4 sm:px-6 shadow-2xl flex items-center justify-between gap-3 sm:hidden"
          >
            <div className="min-w-0 tabular-nums">
              <span className="text-xs text-muted-foreground font-medium block truncate">
                {selectedSeats.length} seat
                {selectedSeats.length > 1 ? "s" : ""} • incl. ₹
                {priceBreakdown.platformAndGstFee} GST
              </span>
              <div className="text-xl font-black text-primary leading-tight">
                ₹{priceBreakdown.totalPayable}
              </div>
            </div>
            <Button
              onClick={() => setStep("PAYMENT")}
              className="font-bold rounded-xl shadow-md shrink-0"
            >
              Continue →
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
