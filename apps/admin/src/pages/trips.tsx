import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { motion } from "motion/react"
import {
  Plus,
  Trash2,
  CalendarDays,
  Pencil,
  Search,
  Activity,
  Clock,
  CheckCircle2,
  Users,
  AlertCircle,
} from "lucide-react"
import { toast } from "sonner"

import { tripsApi } from "@/api/trips"
import { routesApi } from "@/api/routes"
import { busesApi } from "@/api/buses"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { QueryErrorState } from "@/components/ui/query-error-state"
import { EASE_OUT } from "@/lib/motion"
import { cn } from "@/lib/utils"

const TRIP_STATUSES = [
  "SCHEDULED",
  "BOARDING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const

const TRIP_FILTERS = ["ALL", ...TRIP_STATUSES] as const

type TripStatus = (typeof TRIP_STATUSES)[number]
type TripFilter = (typeof TRIP_FILTERS)[number]

interface TripSeat {
  status?: string
}

interface TripRecord {
  id: string
  routeId: string
  busId: string
  departureTime: string
  arrivalTime: string
  status: TripStatus
  route?: { name?: string }
  bus?: { number?: string; capacity?: number }
  seats?: TripSeat[]
}

interface RouteOption {
  id: string
  name: string
}

interface BusOption {
  id: string
  number: string
  capacity: number
}

interface TripFormState {
  routeId: string
  busId: string
  departureTime: string
  arrivalTime: string
  status: TripStatus
}

const EMPTY_FORM: TripFormState = {
  routeId: "",
  busId: "",
  departureTime: "",
  arrivalTime: "",
  status: "SCHEDULED",
}

function isTripFilter(value: string | null): value is TripFilter {
  return value !== null && (TRIP_FILTERS as readonly string[]).includes(value)
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string } } })
      .response
    if (resp?.data?.message) return resp.data.message
  }
  return fallback
}

function formatForDateTimeLocal(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ""
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}

export function TripsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialogMode, setDialogMode] = useState<"create" | "edit" | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<TripFormState>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [tripToDelete, setTripToDelete] = useState<TripRecord | null>(null)
  const [updatingStatusTripIds, setUpdatingStatusTripIds] = useState<
    Set<string>
  >(() => new Set())

  const search = searchParams.get("q") ?? ""
  const rawStatus = searchParams.get("status")?.toUpperCase() ?? null
  const statusFilter: TripFilter = isTripFilter(rawStatus) ? rawStatus : "ALL"

  const updateParams = (next: { q?: string; status?: TripFilter }) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        if (next.q !== undefined) {
          if (next.q) params.set("q", next.q)
          else params.delete("q")
        }
        if (next.status !== undefined) {
          if (next.status === "ALL") params.delete("status")
          else params.set("status", next.status)
        }
        return params
      },
      { replace: true }
    )
  }

  const {
    data: trips,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<TripRecord[]>({
    queryKey: ["trips"],
    queryFn: tripsApi.getAll,
  })

  const { data: routes } = useQuery<RouteOption[]>({
    queryKey: ["routes"],
    queryFn: routesApi.getAll,
  })

  const { data: buses } = useQuery<BusOption[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  })

  const closeFormModal = () => {
    setDialogMode(null)
    setEditingId(null)
    setFormData(EMPTY_FORM)
    setFormError(null)
  }

  const openCreateModal = () => {
    setEditingId(null)
    setFormData(EMPTY_FORM)
    setFormError(null)
    setDialogMode("create")
  }

  const openEditModal = (trip: TripRecord) => {
    setEditingId(trip.id)
    setFormError(null)
    setFormData({
      routeId: trip.routeId,
      busId: trip.busId,
      departureTime: formatForDateTimeLocal(trip.departureTime),
      arrivalTime: formatForDateTimeLocal(trip.arrivalTime),
      status: trip.status || "SCHEDULED",
    })
    setDialogMode("edit")
  }

  const createMutation = useMutation({
    mutationFn: (newTrip: {
      routeId: string
      busId: string
      departureTime: string
      arrivalTime: string
      status: TripStatus
    }) => tripsApi.create(newTrip),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      closeFormModal()
      toast.success("Trip scheduled successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to schedule trip"))
    },
  })

  const updateMutation = useMutation({
    mutationFn: (data: {
      id: string
      trip: {
        routeId: string
        busId: string
        departureTime: string
        arrivalTime: string
        status: TripStatus
      }
    }) => tripsApi.update(data.id, data.trip),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      closeFormModal()
      toast.success("Trip updated successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to update trip"))
    },
  })

  const quickStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TripStatus }) =>
      tripsApi.update(id, { status }),
    onMutate: ({ id }) => {
      setUpdatingStatusTripIds((prev) => {
        const next = new Set(prev)
        next.add(id)
        return next
      })
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      toast.success(
        `Trip status updated to ${variables.status.replace("_", " ")}`
      )
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to update status"))
    },
    onSettled: (_, __, variables) => {
      setUpdatingStatusTripIds((prev) => {
        if (!prev.has(variables.id)) return prev
        const next = new Set(prev)
        next.delete(variables.id)
        return next
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => tripsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      setTripToDelete(null)
      toast.success("Trip deleted")
    },
    onError: (error) => {
      toast.error(
        getApiErrorMessage(
          error,
          "Failed to delete trip (check if active bookings exist)"
        )
      )
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    const depDate = new Date(formData.departureTime)
    const arrDate = new Date(formData.arrivalTime)

    if (Number.isNaN(depDate.getTime()) || Number.isNaN(arrDate.getTime())) {
      const msg = "Please enter valid departure and arrival date/times."
      setFormError(msg)
      toast.error(msg)
      return
    }

    if (arrDate.getTime() <= depDate.getTime()) {
      const msg = "Arrival time must be strictly after departure time."
      setFormError(msg)
      toast.error(msg)
      return
    }

    const payload = {
      routeId: formData.routeId,
      busId: formData.busId,
      departureTime: depDate.toISOString(),
      arrivalTime: arrDate.toISOString(),
      status: formData.status,
    }

    if (dialogMode === "edit" && editingId) {
      updateMutation.mutate({ id: editingId, trip: payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: trips?.length ?? 0,
      SCHEDULED: 0,
      BOARDING: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    }
    for (const t of trips ?? []) {
      if (t.status && t.status in counts) counts[t.status] += 1
    }
    return counts
  }, [trips])

  const filteredTrips = useMemo(() => {
    if (!trips) return []
    const query = search.toLowerCase().trim()
    return trips.filter((t) => {
      const matchesStatus = statusFilter === "ALL" || t.status === statusFilter
      if (!query) return matchesStatus

      const routeMatch = t.route?.name?.toLowerCase().includes(query)
      const busMatch = t.bus?.number?.toLowerCase().includes(query)
      const idMatch = t.id?.toLowerCase().includes(query)

      return matchesStatus && Boolean(routeMatch || busMatch || idMatch)
    })
  }, [trips, search, statusFilter])

  const activeCount = statusCounts.IN_PROGRESS
  const scheduledCount = statusCounts.SCHEDULED + statusCounts.BOARDING

  const getStatusColor = (status: string) => {
    switch (status) {
      case "SCHEDULED":
        return "bg-primary/12 text-primary-ink border-primary/25"
      case "BOARDING":
        return "bg-warning/12 text-warning border-warning/25"
      case "IN_PROGRESS":
        return "bg-success/12 text-success border-success/25"
      case "COMPLETED":
        return "bg-secondary text-muted-foreground border-border"
      case "CANCELLED":
        return "bg-destructive/12 text-destructive-ink border-destructive/25"
      default:
        return "bg-secondary text-muted-foreground border-border"
    }
  }

  const isSubmitting = createMutation.isPending || updateMutation.isPending

  return (
    <div className="space-y-4">
      {/* Compact Toolbar */}
      <div className="flex flex-col gap-3 p-3 rounded-xl card-linear">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search route, bus number, or trip ID..."
              value={search}
              onChange={(e) => updateParams({ q: e.target.value })}
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <Badge
              variant="outline"
              className="bg-success/12 text-success border-success/25 px-2.5 py-1 text-xs font-semibold"
            >
              <Activity className="w-3.5 h-3.5 mr-1" />
              {activeCount} Active
            </Badge>
            <Badge
              variant="outline"
              className="bg-primary/12 text-primary-ink border-primary/25 px-2.5 py-1 text-xs font-semibold"
            >
              <Clock className="w-3.5 h-3.5 mr-1" />
              {scheduledCount} Scheduled
            </Badge>
            <Button onClick={openCreateModal} className="font-semibold btn-tactile">
              <Plus className="mr-1.5 h-4 w-4" /> Schedule Trip
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {TRIP_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => updateParams({ status })}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums btn-tactile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                statusFilter === status
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground"
              }`}
            >
              {status.replace("_", " ")}{" "}
              <span className="opacity-75 ml-0.5">
                ({statusCounts[status] ?? 0})
              </span>
            </button>
          ))}
        </div>
      </div>

      {isError ? (
        <QueryErrorState
          title="Unable to load trip schedule"
          description="Could not retrieve scheduled trips from the server."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : (
        <div className="rounded-xl card-linear overflow-hidden tabular-nums">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent border-b border-border bg-secondary/40">
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Route & Transit Line
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Assigned Bus
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Departure & Arrival
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Seat Occupancy
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Dispatch Status
                  </TableHead>
                  <TableHead className="text-right text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell>
                        <Skeleton className="h-4 w-[150px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[90px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[180px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-5 w-[110px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-8 w-[125px] rounded-md" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Skeleton className="h-9 w-20 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredTrips.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="h-32 text-center text-muted-foreground"
                    >
                      <div className="flex flex-col items-center justify-center space-y-1">
                        <CalendarDays className="h-7 w-7 text-muted-foreground/60 mb-1" />
                        <p className="text-sm font-medium text-foreground">
                          No trips match your filter
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Try clearing your search query or selecting a different status.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredTrips.map((trip) => {
                    const seats = Array.isArray(trip.seats) ? trip.seats : []
                    const totalSeats =
                      seats.length > 0 ? seats.length : trip.bus?.capacity ?? 0
                    const bookedCount = seats.filter(
                      (s) => s.status === "BOOKED"
                    ).length
                    const reservedCount = seats.filter(
                      (s) => s.status === "RESERVED"
                    ).length
                    const availableCount = Math.max(
                      0,
                      totalSeats - bookedCount - reservedCount
                    )
                    const occupancyRatio =
                      totalSeats > 0
                        ? Math.min(
                            1,
                            (bookedCount + reservedCount) / totalSeats
                          )
                        : 0
                    const occupancyPct = Math.round(occupancyRatio * 100)
                    const isUpdatingStatus = updatingStatusTripIds.has(trip.id)

                    return (
                      <TableRow
                        key={trip.id}
                        className="row-hover-subtle border-b border-border/60 transition-colors"
                      >
                        <TableCell className="font-medium max-w-[240px]">
                          <div className="flex items-center text-sm font-semibold text-foreground min-w-0">
                            <CalendarDays className="mr-2 h-4 w-4 text-primary-ink shrink-0" />
                            <span
                              className="truncate"
                              title={trip.route?.name || "Transit Route"}
                            >
                              {trip.route?.name || "Transit Route"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <span className="font-mono text-xs font-semibold px-2 py-1 rounded bg-secondary border border-border">
                            {trip.bus?.number || "Unassigned"}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="text-xs space-y-0.5">
                            <div className="flex items-center gap-1.5 text-foreground font-medium">
                              <Clock className="w-3 h-3 text-success shrink-0" />
                              <span>
                                Dep:{" "}
                                {new Date(trip.departureTime).toLocaleDateString(
                                  "en-IN",
                                  {
                                    month: "short",
                                    day: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  }
                                )}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-muted-foreground">
                              <CheckCircle2 className="w-3 h-3 text-muted-foreground shrink-0" />
                              <span>
                                Arr:{" "}
                                {new Date(trip.arrivalTime).toLocaleDateString(
                                  "en-IN",
                                  {
                                    month: "short",
                                    day: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  }
                                )}
                              </span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="space-y-1 min-w-[136px]">
                            <div className="flex items-center justify-between text-xs gap-2">
                              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                                <Users className="w-3 h-3 text-primary-ink shrink-0" />
                                {availableCount}/{totalSeats} free
                              </span>
                              <span className="text-xs font-mono text-muted-foreground">
                                {occupancyPct}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                              <motion.div
                                initial={false}
                                animate={{ scaleX: occupancyRatio }}
                                transition={{ duration: 0.22, ease: EASE_OUT }}
                                style={{ transformOrigin: "left" }}
                                className={cn(
                                  "h-full w-full rounded-full",
                                  occupancyPct >= 80
                                    ? "bg-success"
                                    : occupancyPct >= 40
                                      ? "bg-primary"
                                      : "bg-primary/60"
                                )}
                              />
                            </div>
                            {reservedCount > 0 && (
                              <div className="text-xs text-warning font-medium">
                                {reservedCount} held
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <select
                            aria-label={`Update dispatch status for ${trip.route?.name || "trip"}`}
                            value={trip.status}
                            disabled={isUpdatingStatus}
                            onChange={(e) => {
                              const nextStatus = e.target.value as TripStatus
                              if (nextStatus !== trip.status) {
                                quickStatusMutation.mutate({
                                  id: trip.id,
                                  status: nextStatus,
                                })
                              }
                            }}
                            className={cn(
                              "h-8 rounded-lg border px-2.5 text-xs font-semibold outline-none cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 [&>option]:bg-background [&>option]:text-foreground",
                              getStatusColor(trip.status),
                              isUpdatingStatus && "opacity-60 cursor-wait"
                            )}
                          >
                            {TRIP_STATUSES.map((status) => (
                              <option key={status} value={status}>
                                {status.replace("_", " ")}
                              </option>
                            ))}
                          </select>
                        </TableCell>
                        <TableCell className="text-right space-x-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Edit trip"
                            className="h-9 w-9 text-primary-ink hover:bg-primary/10 hover:text-primary-ink btn-tactile"
                            onClick={() => openEditModal(trip)}
                          >
                            <Pencil className="h-4 w-4" />
                            <span className="sr-only">Edit trip</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete trip"
                            className="h-9 w-9 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink btn-tactile"
                            onClick={() => setTripToDelete(trip)}
                          >
                            <Trash2 className="h-4 w-4" />
                            <span className="sr-only">Delete trip</span>
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Create / Edit Trip Dialog */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) closeFormModal()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialogMode === "edit" ? "Edit Trip Schedule" : "Schedule New Trip"}
            </DialogTitle>
            <DialogDescription>
              {dialogMode === "edit"
                ? "Update bus assignment, route, schedule times, or dispatch status."
                : "Assign an available bus to a route and designate departure/arrival schedules."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive-ink"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="trip-route">Route</Label>
                <select
                  id="trip-route"
                  className="flex h-9 w-full rounded-lg border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={formData.routeId}
                  onChange={(e) =>
                    setFormData({ ...formData, routeId: e.target.value })
                  }
                  required
                >
                  <option value="" disabled>
                    Select a route
                  </option>
                  {routes?.map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="trip-bus">Bus</Label>
                <select
                  id="trip-bus"
                  className="flex h-9 w-full rounded-lg border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={formData.busId}
                  onChange={(e) =>
                    setFormData({ ...formData, busId: e.target.value })
                  }
                  required
                >
                  <option value="" disabled>
                    Select a bus
                  </option>
                  {buses?.map((bus) => (
                    <option key={bus.id} value={bus.id}>
                      {bus.number} ({bus.capacity} seats)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="trip-departure">Departure</Label>
                  <Input
                    id="trip-departure"
                    type="datetime-local"
                    value={formData.departureTime}
                    onChange={(e) => {
                      setFormError(null)
                      setFormData({
                        ...formData,
                        departureTime: e.target.value,
                      })
                    }}
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="trip-arrival">Arrival</Label>
                  <Input
                    id="trip-arrival"
                    type="datetime-local"
                    min={formData.departureTime || undefined}
                    value={formData.arrivalTime}
                    onChange={(e) => {
                      setFormError(null)
                      setFormData({ ...formData, arrivalTime: e.target.value })
                    }}
                    required
                  />
                </div>
              </div>

              {dialogMode === "edit" && (
                <div className="grid gap-2">
                  <Label htmlFor="trip-status">Dispatch Status</Label>
                  <select
                    id="trip-status"
                    className="flex h-9 w-full rounded-lg border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as TripStatus,
                      })
                    }
                  >
                    {TRIP_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeFormModal}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting
                  ? dialogMode === "edit"
                    ? "Updating..."
                    : "Scheduling..."
                  : dialogMode === "edit"
                    ? "Update Trip"
                    : "Schedule Trip"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(tripToDelete)}
        onOpenChange={(open) => {
          if (!open) setTripToDelete(null)
        }}
        variant="destructive"
        title="Delete Trip Schedule"
        description={
          tripToDelete ? (
            <span>
              Delete the scheduled trip on{" "}
              <strong className="text-foreground">
                {tripToDelete.route?.name || "this route"}
              </strong>{" "}
              (Coach{" "}
              <strong className="font-mono text-foreground">
                {tripToDelete.bus?.number || "Unassigned"}
              </strong>
              )?
            </span>
          ) : null
        }
        confirmLabel="Delete Trip"
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (tripToDelete) {
            deleteMutation.mutate(tripToDelete.id)
          }
        }}
      />
    </div>
  )
}
