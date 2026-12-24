import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Plus,
  Trash2,
  Map as MapIcon,
  Navigation,
  Pencil,
  ArrowUp,
  ArrowDown,
  Search,
  RotateCcw,
  MapPin,
  Check,
  AlertCircle,
} from "lucide-react"
import { toast } from "sonner"

import { routesApi } from "@/api/routes"
import { stopsApi } from "@/api/stops"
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
import { haversineDistanceKm } from "@/lib/fare"
import { cn } from "@/lib/utils"

interface StopRecord {
  id: string
  name: string
  latitude: number | string
  longitude: number | string
}

interface RouteStopRecord {
  stopId: string
  order: number
  distanceFromStart?: number | string
  stop?: StopRecord
}

interface RouteRecord {
  id: string
  name: string
  stops?: RouteStopRecord[]
}

interface BuilderStopItem {
  stopId: string
  name: string
  latitude: number
  longitude: number
  distanceFromStart: string
  isManualDistance: boolean
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string } } })
      .response
    if (resp?.data?.message) return resp.data.message
  }
  return fallback
}

function recalculateStopDistances(
  items: BuilderStopItem[],
  forceAll = false
): BuilderStopItem[] {
  return items.reduce<BuilderStopItem[]>((acc, item, index) => {
    if (index === 0) {
      acc.push({
        ...item,
        distanceFromStart:
          forceAll || !item.isManualDistance ? "0" : item.distanceFromStart,
        isManualDistance: forceAll ? false : item.isManualDistance,
      })
      return acc
    }

    if (!forceAll && item.isManualDistance) {
      acc.push(item)
      return acc
    }

    const prev = acc[index - 1]
    const prevDist = parseFloat(prev.distanceFromStart)
    const safePrevDist =
      Number.isFinite(prevDist) && prevDist >= 0 ? prevDist : 0
    const segmentKm = haversineDistanceKm(
      prev.latitude,
      prev.longitude,
      item.latitude,
      item.longitude
    )
    const cumulative = Math.round((safePrevDist + segmentKm) * 10) / 10

    acc.push({
      ...item,
      distanceFromStart: String(cumulative),
      isManualDistance: false,
    })
    return acc
  }, [])
}

export function RoutesPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const [dialogMode, setDialogMode] = useState<"create" | "edit" | null>(null)
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null)
  const [routeName, setRouteName] = useState("")
  const [builderStops, setBuilderStops] = useState<BuilderStopItem[]>([])
  const [stopSearch, setStopSearch] = useState("")
  const [routeToDelete, setRouteToDelete] = useState<RouteRecord | null>(null)

  const routeSearch = searchParams.get("q") ?? ""
  const setRouteSearch = (value: string) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        if (value) params.set("q", value)
        else params.delete("q")
        return params
      },
      { replace: true }
    )
  }

  const {
    data: routes,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<RouteRecord[]>({
    queryKey: ["routes"],
    queryFn: routesApi.getAll,
  })

  const {
    data: stops,
    isError: stopsError,
    isFetching: stopsFetching,
    refetch: refetchStops,
  } = useQuery<StopRecord[]>({
    queryKey: ["stops"],
    queryFn: stopsApi.getAll,
  })

  const resetBuilder = () => {
    setDialogMode(null)
    setEditingRouteId(null)
    setRouteName("")
    setBuilderStops([])
    setStopSearch("")
  }

  const openCreateModal = () => {
    setEditingRouteId(null)
    setRouteName("")
    setBuilderStops([])
    setStopSearch("")
    setDialogMode("create")
  }

  const openEditModal = (route: RouteRecord) => {
    const sorted = [...(route.stops ?? [])].sort((a, b) => a.order - b.order)

    let runningAuto = 0
    const hydrated: BuilderStopItem[] = sorted.map((rs, idx) => {
      const lat = Number(rs.stop?.latitude ?? 0)
      const lng = Number(rs.stop?.longitude ?? 0)
      if (idx > 0) {
        const prev = sorted[idx - 1]
        runningAuto += haversineDistanceKm(
          Number(prev.stop?.latitude ?? 0),
          Number(prev.stop?.longitude ?? 0),
          lat,
          lng
        )
      }
      const savedDist = Number(rs.distanceFromStart ?? 0)
      const expectedAuto = Math.round(runningAuto * 10) / 10
      const isManual = Math.abs(savedDist - expectedAuto) > 0.2

      return {
        stopId: rs.stopId,
        name: rs.stop?.name || rs.stopId,
        latitude: lat,
        longitude: lng,
        distanceFromStart: String(savedDist),
        isManualDistance: isManual,
      }
    })

    setEditingRouteId(route.id)
    setRouteName(route.name || "")
    setBuilderStops(hydrated)
    setStopSearch("")
    setDialogMode("edit")
  }

  const createMutation = useMutation({
    mutationFn: (payload: {
      name: string
      stops: { stopId: string; order: number; distanceFromStart: number }[]
    }) => routesApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routes"] })
      resetBuilder()
      toast.success("Route created successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to create route"))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string
      payload: {
        name: string
        stops: { stopId: string; order: number; distanceFromStart: number }[]
      }
    }) => routesApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routes"] })
      queryClient.invalidateQueries({ queryKey: ["trips"] })
      resetBuilder()
      toast.success("Route updated successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to update route"))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => routesApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routes"] })
      setRouteToDelete(null)
      toast.success("Route deleted")
    },
    onError: (error) => {
      toast.error(
        getApiErrorMessage(
          error,
          "Failed to delete route (ensure no trips depend on it)"
        )
      )
    },
  })

  const selectedStopIds = useMemo(
    () => new Set(builderStops.map((s) => s.stopId)),
    [builderStops]
  )

  const filteredAvailableStops = useMemo(() => {
    const q = stopSearch.trim().toLowerCase()
    return (stops ?? []).filter((stop) =>
      !q ? true : stop.name?.toLowerCase().includes(q)
    )
  }, [stops, stopSearch])

  // Real-time distance validation (non-negative + monotonic non-decreasing)
  const distanceValidation = useMemo(() => {
    const invalidIndices = new Set<number>()
    let message: string | null = null

    for (let i = 0; i < builderStops.length; i += 1) {
      const raw = builderStops[i].distanceFromStart.trim()
      const current = raw === "" ? NaN : Number(raw)
      if (!Number.isFinite(current) || current < 0) {
        invalidIndices.add(i)
        if (!message) {
          message = `Stop #${i + 1} (${builderStops[i].name}) must have a non-negative distance.`
        }
        continue
      }

      if (i > 0) {
        const prevRaw = builderStops[i - 1].distanceFromStart.trim()
        const prev = prevRaw === "" ? NaN : Number(prevRaw)
        if (Number.isFinite(prev) && current < prev) {
          invalidIndices.add(i)
          if (!message) {
            message = `Stop #${i + 1} (${builderStops[i].name}: ${current} km) must be >= Stop #${i} (${builderStops[i - 1].name}: ${prev} km).`
          }
        }
      }
    }

    return {
      isValid: invalidIndices.size === 0,
      invalidIndices,
      message,
    }
  }, [builderStops])

  const addStopToBuilder = (stop: StopRecord) => {
    if (selectedStopIds.has(stop.id)) {
      toast.info(`${stop.name} is already in this route`)
      return
    }

    const next = recalculateStopDistances([
      ...builderStops,
      {
        stopId: stop.id,
        name: stop.name,
        latitude: Number(stop.latitude),
        longitude: Number(stop.longitude),
        distanceFromStart: "0",
        isManualDistance: false,
      },
    ])
    setBuilderStops(next)
  }

  const moveStop = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= builderStops.length) return

    const copy = [...builderStops]
    const [moved] = copy.splice(index, 1)
    copy.splice(target, 0, moved)

    if (index === 0 || target === 0) {
      copy[0] = { ...copy[0], distanceFromStart: "0", isManualDistance: false }
    }

    setBuilderStops(recalculateStopDistances(copy))
  }

  const removeStop = (index: number) => {
    const copy = builderStops.filter((_, idx) => idx !== index)
    if (copy.length > 0 && index === 0) {
      copy[0] = { ...copy[0], distanceFromStart: "0", isManualDistance: false }
    }
    setBuilderStops(recalculateStopDistances(copy))
  }

  const updateStopDistance = (index: number, rawValue: string) => {
    setBuilderStops((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? { ...item, distanceFromStart: rawValue, isManualDistance: true }
          : item
      )
    )
  }

  const resetAllDistances = () => {
    setBuilderStops((prev) => recalculateStopDistances(prev, true))
    toast.success("Distances recalculated using Haversine coordinates")
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedName = routeName.trim()
    if (trimmedName.length < 2) {
      toast.error("Route name must be at least 2 characters")
      return
    }
    if (builderStops.length < 2) {
      toast.error("Select at least 2 stops to form a route")
      return
    }
    if (!distanceValidation.isValid) {
      toast.error(
        distanceValidation.message ||
          "Stop distances must be non-negative and monotonically increasing."
      )
      return
    }

    const formattedStops = builderStops.map((item, idx) => ({
      stopId: item.stopId,
      order: idx + 1,
      distanceFromStart: Number(item.distanceFromStart.trim()),
    }))

    const payload = { name: trimmedName, stops: formattedStops }
    if (dialogMode === "edit" && editingRouteId) {
      updateMutation.mutate({ id: editingRouteId, payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const totalBuilderKm = useMemo(() => {
    if (builderStops.length === 0) return 0
    const last = parseFloat(
      builderStops[builderStops.length - 1].distanceFromStart
    )
    return Number.isFinite(last) ? last : 0
  }, [builderStops])

  const filteredRoutes = useMemo(() => {
    const q = routeSearch.trim().toLowerCase()
    if (!q) return routes ?? []
    return (routes ?? []).filter((route) => {
      const nameMatch = route.name?.toLowerCase().includes(q)
      const stopMatch = route.stops?.some((rs) =>
        rs.stop?.name?.toLowerCase().includes(q)
      )
      return nameMatch || stopMatch
    })
  }, [routes, routeSearch])

  const isSubmitting = createMutation.isPending || updateMutation.isPending

  return (
    <div className="space-y-4">
      {/* Compact Single-Line Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl card-linear">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search routes or stop names..."
              value={routeSearch}
              onChange={(e) => setRouteSearch(e.target.value)}
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>
          <span className="text-xs font-mono text-muted-foreground tabular-nums whitespace-nowrap">
            {filteredRoutes.length}{" "}
            {filteredRoutes.length === 1 ? "route" : "routes"}
          </span>
        </div>

        <Button
          onClick={openCreateModal}
          className="font-semibold self-start sm:self-auto shrink-0 btn-tactile"
        >
          <Plus className="mr-1.5 h-4 w-4" /> Add Route
        </Button>
      </div>

      {isError ? (
        <QueryErrorState
          title="Unable to load transit routes"
          description="Could not retrieve corridor definitions from the server."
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
                    Route Name
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Stops & Distance
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Corridor Path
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
                        <Skeleton className="h-4 w-[180px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[100px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[300px]" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Skeleton className="h-9 w-20 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredRoutes.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-28 text-center text-muted-foreground text-xs"
                    >
                      {routes?.length === 0
                        ? "No routes defined yet."
                        : "No routes match your search."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRoutes.map((route) => {
                    const sortedStops = [...(route.stops ?? [])].sort(
                      (a, b) => a.order - b.order
                    )
                    const totalKm =
                      sortedStops.length > 0
                        ? Number(
                            sortedStops[sortedStops.length - 1]
                              .distanceFromStart ?? 0
                          )
                        : 0

                    return (
                      <TableRow
                        key={route.id}
                        className="row-hover-subtle border-b border-border/60 transition-colors"
                      >
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2 min-w-0">
                            <MapIcon className="h-4 w-4 text-primary-ink shrink-0" />
                            <span className="font-semibold text-foreground truncate">
                              {route.name}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <Badge variant="secondary" className="tabular-nums">
                              {sortedStops.length}{" "}
                              {sortedStops.length === 1 ? "stop" : "stops"}
                            </Badge>
                            <Badge
                              variant="outline"
                              className="font-mono text-xs tabular-nums"
                            >
                              {totalKm.toFixed(1)} km
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 flex-wrap text-xs text-muted-foreground max-w-xl">
                            {sortedStops.map((rs, i) => (
                              <span
                                key={rs.stopId}
                                className="inline-flex items-center gap-1"
                              >
                                <span className="text-foreground font-medium">
                                  {rs.stop?.name || rs.stopId}
                                </span>
                                <span className="text-xs font-mono opacity-75">
                                  ({Number(rs.distanceFromStart ?? 0).toFixed(1)}
                                  km)
                                </span>
                                {i < sortedStops.length - 1 && (
                                  <Navigation className="mx-0.5 h-3 w-3 rotate-90 text-primary-ink/70" />
                                )}
                              </span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-right space-x-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Edit route"
                            className="h-9 w-9 text-primary-ink hover:bg-primary/10 hover:text-primary-ink btn-tactile"
                            onClick={() => openEditModal(route)}
                          >
                            <Pencil className="h-4 w-4" />
                            <span className="sr-only">Edit route</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete route"
                            className="h-9 w-9 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink btn-tactile"
                            onClick={() => setRouteToDelete(route)}
                          >
                            <Trash2 className="h-4 w-4" />
                            <span className="sr-only">Delete route</span>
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

      {/* Create / Edit Route Visual Stop Builder Modal (laptop-height-friendly) */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) resetBuilder()
        }}
      >
        <DialogContent className="max-w-4xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden p-0">
          <DialogHeader className="px-6 pt-5 pb-3 border-b border-border shrink-0">
            <DialogTitle>
              {dialogMode === "edit" ? "Edit Transit Route" : "Create New Route"}
            </DialogTitle>
            <DialogDescription>
              Pick stops in order, adjust sequence, and ensure cumulative distances
              increase along the corridor.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSubmit}
            className="flex flex-col flex-1 min-h-0 overflow-hidden"
          >
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4 scrollbar-thin">
              <div className="grid gap-2">
                <Label htmlFor="route-name">Route Name</Label>
                <Input
                  id="route-name"
                  value={routeName}
                  onChange={(e) => setRouteName(e.target.value)}
                  placeholder="e.g. Majestic to Electronic City Express"
                  minLength={2}
                  maxLength={100}
                  required
                />
              </div>

              {!distanceValidation.isValid && distanceValidation.message && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive-ink"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{distanceValidation.message}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                {/* Left: Searchable Stop Picker */}
                <div className="md:col-span-2 rounded-lg border border-border bg-secondary/20 p-3 flex flex-col gap-2.5 min-h-0">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      1. Add Stops
                    </Label>
                    <span className="text-xs font-mono text-muted-foreground tabular-nums">
                      {stops?.length ?? 0} available
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={stopSearch}
                      onChange={(e) => setStopSearch(e.target.value)}
                      placeholder="Filter stops..."
                      className="pl-8 h-8 text-xs bg-background"
                    />
                  </div>

                  <div className="max-h-[min(320px,40dvh)] min-h-[160px] overflow-y-auto space-y-1 pr-1 scrollbar-thin">
                    {stopsError ? (
                      <QueryErrorState
                        title="Stops unavailable"
                        description="Could not load stops list."
                        onRetry={() => void refetchStops()}
                        isRetrying={stopsFetching}
                        className="p-4"
                      />
                    ) : filteredAvailableStops.length === 0 ? (
                      <div className="py-8 text-center text-xs text-muted-foreground">
                        No matching stops found.
                      </div>
                    ) : (
                      filteredAvailableStops.map((stop) => {
                        const alreadyAdded = selectedStopIds.has(stop.id)
                        return (
                          <button
                            key={stop.id}
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => addStopToBuilder(stop)}
                            className={cn(
                              "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs border transition-colors btn-tactile",
                              alreadyAdded
                                ? "border-primary/25 bg-primary/5 text-muted-foreground cursor-default"
                                : "border-border bg-background hover:border-primary/50 hover:bg-primary/5 cursor-pointer"
                            )}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground truncate flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                                <span className="truncate">{stop.name}</span>
                              </div>
                              <div className="text-xs font-mono text-muted-foreground tabular-nums">
                                {Number(stop.latitude).toFixed(4)},{" "}
                                {Number(stop.longitude).toFixed(4)}
                              </div>
                            </div>

                            {alreadyAdded ? (
                              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary-ink shrink-0">
                                <Check className="w-3 h-3" /> Added
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-primary-ink shrink-0">
                                + Add
                              </span>
                            )}
                          </button>
                        )
                      })
                    )}
                  </div>
                </div>

                {/* Right: Ordered Corridor Builder */}
                <div className="md:col-span-3 rounded-lg border border-border bg-card p-3 flex flex-col gap-2.5 min-h-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      2. Corridor ({builderStops.length}{" "}
                      {builderStops.length === 1 ? "stop" : "stops"})
                    </Label>
                    {builderStops.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={resetAllDistances}
                        className="h-7 px-2 text-xs text-primary-ink hover:bg-primary/10"
                      >
                        <RotateCcw className="w-3 h-3 mr-1" />
                        Recalculate Haversine
                      </Button>
                    )}
                  </div>

                  <div className="max-h-[min(320px,40dvh)] min-h-[160px] overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                    {builderStops.length === 0 ? (
                      <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center p-6 border border-dashed border-border rounded-lg text-muted-foreground space-y-1.5">
                        <Navigation className="w-6 h-6 text-muted-foreground/60" />
                        <p className="text-xs font-semibold text-foreground">
                          Corridor is empty
                        </p>
                        <p className="text-xs max-w-xs">
                          Select at least 2 stops from the left list to build the
                          ordered route.
                        </p>
                      </div>
                    ) : (
                      builderStops.map((item, idx) => {
                        const isInvalid =
                          distanceValidation.invalidIndices.has(idx)
                        return (
                          <div
                            key={item.stopId}
                            className={cn(
                              "rounded-lg border p-2.5 flex items-center justify-between gap-2",
                              isInvalid
                                ? "border-destructive/50 bg-destructive/8"
                                : "border-border bg-secondary/20"
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {idx + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div
                                  className="text-xs font-semibold text-foreground truncate"
                                  title={item.name}
                                >
                                  {item.name}
                                </div>
                                <div className="text-xs font-mono text-muted-foreground tabular-nums">
                                  {idx === 0
                                    ? "Origin"
                                    : item.isManualDistance
                                      ? "Manual"
                                      : "Auto km"}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <Input
                                type="number"
                                step="0.1"
                                min="0"
                                aria-invalid={isInvalid}
                                aria-label={`Distance from start in km for ${item.name}`}
                                value={item.distanceFromStart}
                                onChange={(e) =>
                                  updateStopDistance(idx, e.target.value)
                                }
                                className={cn(
                                  "w-20 h-8 px-2 text-xs font-mono text-right tabular-nums bg-background",
                                  isInvalid &&
                                    "border-destructive focus-visible:ring-destructive"
                                )}
                              />
                              <span className="text-xs font-mono text-muted-foreground">
                                km
                              </span>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                disabled={idx === 0}
                                onClick={() => moveStop(idx, -1)}
                                title="Move stop up"
                                aria-label={`Move ${item.name} up`}
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                disabled={idx === builderStops.length - 1}
                                onClick={() => moveStop(idx, 1)}
                                title="Move stop down"
                                aria-label={`Move ${item.name} down`}
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink"
                                onClick={() => removeStop(idx)}
                                title="Remove stop"
                                aria-label={`Remove ${item.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border text-xs tabular-nums">
                    <span className="text-muted-foreground">
                      {builderStops.length < 2
                        ? "Add at least 2 stops"
                        : distanceValidation.isValid
                          ? "Valid monotonic sequence"
                          : "Fix distance order"}
                    </span>
                    <span className="font-mono font-bold text-foreground">
                      Total: {totalBuilderKm.toFixed(1)} km
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="px-6 py-3.5 border-t border-border bg-secondary/20 shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={resetBuilder}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  isSubmitting ||
                  builderStops.length < 2 ||
                  !distanceValidation.isValid
                }
              >
                {isSubmitting
                  ? dialogMode === "edit"
                    ? "Saving..."
                    : "Creating..."
                  : dialogMode === "edit"
                    ? "Save Route Changes"
                    : "Create Route"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(routeToDelete)}
        onOpenChange={(open) => {
          if (!open) setRouteToDelete(null)
        }}
        variant="destructive"
        title="Delete Transit Route"
        description={
          routeToDelete ? (
            <span>
              Delete route{" "}
              <strong className="text-foreground">{routeToDelete.name}</strong>{" "}
              ({routeToDelete.stops?.length ?? 0} stops)? Any trips using this
              route cannot remain orphaned.
            </span>
          ) : null
        }
        confirmLabel="Delete Route"
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (routeToDelete) {
            deleteMutation.mutate(routeToDelete.id)
          }
        }}
      />
    </div>
  )
}
