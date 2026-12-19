import { memo, useEffect, useMemo, useState } from "react"
import { AlertTriangle, Check, RefreshCw, Search, Users, X } from "lucide-react"
import { useQuery } from "@tanstack/react-query"

import { api } from "@/lib/axios"
import { normalizeManifestResponse } from "@/lib/manifest"

function getPaymentBadgeClass(status: string): string {
  switch (status) {
    case "PAID":
      return "bg-emerald-500/12 border-emerald-600/30 dark:border-emerald-400/30 hud-phosphor-emerald"
    case "PENDING":
      return "bg-amber-500/12 border-amber-600/35 dark:border-amber-400/35 hud-phosphor-amber"
    case "FAILED":
    case "REFUNDED":
      return "bg-destructive/12 text-destructive-ink border-destructive/30"
    default:
      return "bg-secondary text-muted-foreground border-border"
  }
}

interface PassengerManifestPanelProps {
  tripId: string
  routeName?: string
  boardedMap: Record<string, boolean>
  onToggleBoarded: (tripId: string, bookingId: string) => void
  onManifestCountChange?: (tripId: string, total: number) => void
}

export const PassengerManifestPanel = memo(function PassengerManifestPanel({
  tripId,
  routeName,
  boardedMap,
  onToggleBoarded,
  onManifestCountChange,
}: PassengerManifestPanelProps) {
  const [searchQuery, setSearchQuery] = useState("")

  const {
    data: manifest,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["trip-manifest", tripId],
    queryFn: async () => {
      const { data } = await api.get(`/trips/${tripId}/manifest`)
      return normalizeManifestResponse(data, tripId)
    },
    enabled: Boolean(tripId),
    retry: (failureCount, err: unknown) => {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404 || status === 403 || status === 401) return false
      return failureCount < 1
    },
  })

  useEffect(() => {
    if (manifest && onManifestCountChange) {
      onManifestCountChange(tripId, manifest.passengers.length)
    }
  }, [manifest, tripId, onManifestCountChange])

  const passengers = useMemo(() => manifest?.passengers ?? [], [manifest?.passengers])

  const filteredPassengers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return passengers
    return passengers.filter((p) => {
      const nameMatch = p.passengerName.toLowerCase().includes(q)
      const seatMatch = String(p.seatNumber).includes(q)
      const emailMatch = p.passengerEmail?.toLowerCase().includes(q) ?? false
      return nameMatch || seatMatch || emailMatch
    })
  }, [passengers, searchQuery])

  // Scoped strictly to active manifest bookingIds so stale cancelled IDs are never counted
  const boardedCount = useMemo(
    () => passengers.filter((p) => Boolean(boardedMap[p.bookingId])).length,
    [passengers, boardedMap]
  )

  const errorStatus = (error as { response?: { status?: number } } | null)?.response?.status
  const errorMessage =
    (error as { response?: { data?: { message?: string } }; message?: string } | null)?.response
      ?.data?.message ||
    (error as { message?: string } | null)?.message ||
    "Unable to load passenger manifest."

  return (
    <div className="space-y-4">
      {/* Header Stats & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-foreground truncate">
              {manifest?.routeName || routeName || "Passenger Manifest"}
            </h3>
            {manifest?.busNumber && (
              <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-secondary border border-border text-muted-foreground shrink-0">
                Coach {manifest.busNumber}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tap any passenger row to mark curbside boarding status.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="min-h-[40px] px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/25 text-primary-ink font-bold text-xs tabular-nums flex items-center">
            {boardedCount} / {passengers.length} Boarded
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            title="Refresh manifest"
            aria-label="Refresh passenger manifest"
            className="hud-tap-target px-3 rounded-xl bg-secondary hover:bg-secondary/80 border border-border text-foreground flex items-center justify-center disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter by seat # or passenger name..."
          aria-label="Filter passengers by seat number or name"
          className="w-full min-h-[48px] pl-10 pr-12 py-2 rounded-xl bg-background border border-input text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            aria-label="Clear passenger search"
            className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* States */}
      {isLoading ? (
        <div className="space-y-2.5" role="status" aria-label="Loading passenger manifest">
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-14 rounded-xl bg-secondary/60 border border-border/50 animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-xl border border-border bg-secondary/40 p-6 text-center space-y-3"
        >
          <div className="mx-auto w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-600/35 dark:border-amber-400/35 hud-phosphor-amber flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-foreground">
              {errorStatus === 404
                ? "Manifest Not Available (404)"
                : "Could Not Load Passenger Manifest"}
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {errorStatus === 404
                ? "No manifest record was found for this trip yet. Check back once bookings are confirmed."
                : errorMessage}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            className="hud-tap-target inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" /> Retry Fetch
          </button>
        </div>
      ) : passengers.length === 0 ? (
        <div className="rounded-xl border border-border/80 bg-secondary/30 p-8 text-center space-y-2">
          <Users className="w-8 h-8 text-muted-foreground mx-auto opacity-80" aria-hidden="true" />
          <p className="text-sm font-bold text-foreground">No Passengers Booked Yet</p>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Reserved and paid passenger tickets for this schedule will appear here automatically.
          </p>
        </div>
      ) : filteredPassengers.length === 0 ? (
        <div className="rounded-xl border border-border/80 bg-secondary/30 p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-foreground">
            No passengers matching &ldquo;{searchQuery}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="hud-tap-target px-4 py-2 rounded-xl bg-secondary border border-border text-xs font-bold hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            Clear Search
          </button>
        </div>
      ) : (
        <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
          {filteredPassengers.map((passenger) => {
            const isBoarded = Boolean(boardedMap[passenger.bookingId])
            return (
              <button
                key={passenger.bookingId}
                type="button"
                role="checkbox"
                aria-checked={isBoarded}
                onClick={() => onToggleBoarded(tripId, passenger.bookingId)}
                className={`hud-tap-target w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                  isBoarded
                    ? "bg-emerald-500/10 border-emerald-600/35 dark:border-emerald-400/35 text-foreground"
                    : "bg-card hover:bg-secondary/60 border-border/80 text-foreground"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                      isBoarded
                        ? "bg-emerald-700 dark:bg-emerald-500 border-emerald-700 dark:border-emerald-500 text-white"
                        : "bg-background border-input text-transparent"
                    }`}
                    aria-hidden="true"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                  </div>

                  <div className="px-2.5 py-1 rounded-lg bg-secondary border border-border text-xs font-mono font-bold tabular-nums shrink-0 text-foreground">
                    #{passenger.seatNumber || "—"}
                  </div>

                  <div className="min-w-0">
                    <div
                      className={`text-sm font-semibold truncate ${
                        isBoarded ? "line-through opacity-80" : ""
                      }`}
                      title={passenger.passengerName}
                    >
                      {passenger.passengerName}
                    </div>
                    {passenger.passengerEmail && (
                      <div
                        className="text-xs text-muted-foreground truncate"
                        title={passenger.passengerEmail}
                      >
                        {passenger.passengerEmail}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${getPaymentBadgeClass(
                      passenger.paymentStatus
                    )}`}
                  >
                    {passenger.paymentStatus}
                  </span>
                  <span
                    className={`hidden sm:inline-block text-xs font-bold whitespace-nowrap ${
                      isBoarded ? "hud-phosphor-emerald" : "text-muted-foreground"
                    }`}
                  >
                    {isBoarded ? "Boarded" : "Mark"}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
})
