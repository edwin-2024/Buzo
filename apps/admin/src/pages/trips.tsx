import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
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
} from "lucide-react";
import { toast } from "sonner";

import { tripsApi } from "@/api/trips";
import { routesApi } from "@/api/routes";
import { busesApi } from "@/api/buses";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

const TRIP_STATUSES = [
  "SCHEDULED",
  "BOARDING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;

type TripStatus = (typeof TRIP_STATUSES)[number];

interface TripFormState {
  routeId: string;
  busId: string;
  departureTime: string;
  arrivalTime: string;
  status: TripStatus;
}

const EMPTY_FORM: TripFormState = {
  routeId: "",
  busId: "",
  departureTime: "",
  arrivalTime: "",
  status: "SCHEDULED",
};

function formatForDateTimeLocal(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function TripsPage() {
  const queryClient = useQueryClient();
  const [dialogMode, setDialogMode] = useState<"create" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [formData, setFormData] = useState<TripFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [tripToDelete, setTripToDelete] = useState<any | null>(null);
  const [updatingStatusTripId, setUpdatingStatusTripId] = useState<
    string | null
  >(null);

  const { data: trips, isLoading } = useQuery({
    queryKey: ["trips"],
    queryFn: tripsApi.getAll,
  });

  const { data: routes } = useQuery({
    queryKey: ["routes"],
    queryFn: routesApi.getAll,
  });

  const { data: buses } = useQuery({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  });

  const closeFormModal = () => {
    setDialogMode(null);
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setFormError(null);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setFormError(null);
    setDialogMode("create");
  };

  const openEditModal = (trip: any) => {
    setEditingId(trip.id);
    setFormError(null);
    setFormData({
      routeId: trip.routeId,
      busId: trip.busId,
      departureTime: formatForDateTimeLocal(trip.departureTime),
      arrivalTime: formatForDateTimeLocal(trip.arrivalTime),
      status: (trip.status as TripStatus) || "SCHEDULED",
    });
    setDialogMode("edit");
  };

  const createMutation = useMutation({
    mutationFn: (newTrip: any) => tripsApi.create(newTrip),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      closeFormModal();
      toast.success("Trip scheduled successfully");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Failed to schedule trip");
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; trip: any }) =>
      tripsApi.update(data.id, data.trip),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      closeFormModal();
      toast.success("Trip updated successfully");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Failed to update trip");
    },
  });

  const quickStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TripStatus }) =>
      tripsApi.update(id, { status }),
    onMutate: ({ id }) => {
      setUpdatingStatusTripId(id);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      toast.success(`Trip status updated to ${variables.status.replace("_", " ")}`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Failed to update status");
    },
    onSettled: () => {
      setUpdatingStatusTripId(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => tripsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      setTripToDelete(null);
      toast.success("Trip deleted");
    },
    onError: (error: any) => {
      toast.error(
        error.response?.data?.message ||
          "Failed to delete trip (check if active bookings exist)"
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const depDate = new Date(formData.departureTime);
    const arrDate = new Date(formData.arrivalTime);

    if (isNaN(depDate.getTime()) || isNaN(arrDate.getTime())) {
      const msg = "Please enter valid departure and arrival date/times.";
      setFormError(msg);
      toast.error(msg);
      return;
    }

    if (arrDate.getTime() <= depDate.getTime()) {
      const msg = "Arrival time must be strictly after departure time.";
      setFormError(msg);
      toast.error(msg);
      return;
    }

    const payload = {
      routeId: formData.routeId,
      busId: formData.busId,
      departureTime: depDate.toISOString(),
      arrivalTime: arrDate.toISOString(),
      status: formData.status,
    };

    if (dialogMode === "edit" && editingId) {
      updateMutation.mutate({ id: editingId, trip: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: trips?.length || 0,
      SCHEDULED: 0,
      BOARDING: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    (trips || []).forEach((t: any) => {
      if (t.status && t.status in counts) {
        counts[t.status] += 1;
      }
    });
    return counts;
  }, [trips]);

  const filteredTrips = useMemo(() => {
    if (!trips) return [];
    return trips.filter((t: any) => {
      const matchesStatus = statusFilter === "ALL" || t.status === statusFilter;
      const query = search.toLowerCase().trim();
      if (!query) return matchesStatus;

      const routeMatch = t.route?.name?.toLowerCase().includes(query);
      const busMatch = t.bus?.number?.toLowerCase().includes(query);
      const idMatch = t.id?.toLowerCase().includes(query);

      return matchesStatus && Boolean(routeMatch || busMatch || idMatch);
    });
  }, [trips, search, statusFilter]);

  const activeCount = statusCounts.IN_PROGRESS;
  const scheduledCount = statusCounts.SCHEDULED + statusCounts.BOARDING;

  const getStatusColor = (status: string) => {
    switch (status) {
      case "SCHEDULED":
        return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25";
      case "BOARDING":
        return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25";
      case "IN_PROGRESS":
        return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25";
      case "COMPLETED":
        return "bg-muted text-muted-foreground border-border";
      case "CANCELLED":
        return "bg-destructive/10 text-destructive border-destructive/25";
      default:
        return "bg-muted text-muted-foreground border-border";
    }
  };

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6">
      {/* Header and stats */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight text-foreground">
            Trips & Dispatch Schedule
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage coach timetables, live seat loads, and dispatch lifecycle statuses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Badge
            variant="outline"
            className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 px-3 py-1 text-xs font-semibold tabular-nums"
          >
            <Activity className="w-3.5 h-3.5 mr-1.5" />
            {activeCount} In Progress
          </Badge>
          <Badge
            variant="outline"
            className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20 px-3 py-1 text-xs font-semibold tabular-nums"
          >
            <Clock className="w-3.5 h-3.5 mr-1.5" />
            {scheduledCount} Scheduled
          </Badge>

          <Button onClick={openCreateModal} className="font-semibold shadow-xs">
            <Plus className="mr-2 h-4 w-4" /> Schedule Trip
          </Button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border/60">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search route, bus number, or trip ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-xs bg-background/80"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {(["ALL", ...TRIP_STATUSES] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                statusFilter === status
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-secondary/60 hover:bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {status.replace("_", " ")}{" "}
              <span className="opacity-75 ml-0.5">({statusCounts[status] ?? 0})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Trips Table */}
      <div className="rounded-xl card-linear overflow-hidden shadow-xs tabular-nums">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent border-b border-border/60 bg-secondary/30">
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
                      <Skeleton className="h-7 w-[120px] rounded-md" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="h-8 w-16 ml-auto" />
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
                      <CalendarDays className="h-8 w-8 text-muted-foreground/50 mb-1" />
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
                filteredTrips.map((trip: any) => {
                  const seats = Array.isArray(trip.seats) ? trip.seats : [];
                  const totalSeats =
                    seats.length > 0 ? seats.length : trip.bus?.capacity || 0;
                  const bookedCount = seats.filter(
                    (s: any) => s.status === "BOOKED"
                  ).length;
                  const reservedCount = seats.filter(
                    (s: any) => s.status === "RESERVED"
                  ).length;
                  const availableCount = Math.max(
                    0,
                    totalSeats - bookedCount - reservedCount
                  );
                  const occupancyPct =
                    totalSeats > 0
                      ? Math.round(((bookedCount + reservedCount) / totalSeats) * 100)
                      : 0;

                  return (
                    <TableRow
                      key={trip.id}
                      className="hover:bg-secondary/40 border-b border-border/40 transition-colors"
                    >
                      <TableCell className="font-medium max-w-[240px]">
                        <div className="flex items-center text-sm font-semibold text-foreground min-w-0">
                          <CalendarDays className="mr-2 h-4 w-4 text-primary shrink-0" />
                          <span
                            className="truncate"
                            title={trip.route?.name || "Transit Route"}
                          >
                            {trip.route?.name || "Transit Route"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold px-2 py-1 rounded bg-secondary/80 border border-border/60">
                          {trip.bus?.number || "Unassigned"}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="text-xs space-y-0.5">
                          <div className="flex items-center gap-1.5 text-foreground font-medium">
                            <Clock className="w-3 h-3 text-emerald-500 shrink-0" />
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
                        <div className="space-y-1 min-w-[130px]">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                              <Users className="w-3 h-3 text-primary shrink-0" />
                              {availableCount}/{totalSeats} free
                            </span>
                            <span className="text-[10px] font-mono text-muted-foreground">
                              {occupancyPct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                            <div
                              style={{ width: `${occupancyPct}%` }}
                              className={cn(
                                "h-full rounded-full transition-[width] duration-300",
                                occupancyPct >= 80
                                  ? "bg-emerald-500"
                                  : occupancyPct >= 40
                                    ? "bg-blue-500"
                                    : "bg-primary/60"
                              )}
                            />
                          </div>
                          {reservedCount > 0 && (
                            <div className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                              {reservedCount} held in checkout
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <select
                          aria-label={`Update dispatch status for ${trip.route?.name || "trip"}`}
                          value={trip.status}
                          disabled={updatingStatusTripId === trip.id}
                          onChange={(e) => {
                            const nextStatus = e.target.value as TripStatus;
                            if (nextStatus !== trip.status) {
                              quickStatusMutation.mutate({
                                id: trip.id,
                                status: nextStatus,
                              });
                            }
                          }}
                          className={cn(
                            "h-7 rounded-md border px-2 text-xs font-semibold outline-none cursor-pointer transition-colors [&>option]:bg-background [&>option]:text-foreground",
                            getStatusColor(trip.status),
                            updatingStatusTripId === trip.id && "opacity-60 cursor-wait"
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
                          className="h-8 w-8 text-primary hover:bg-primary/10 hover:text-primary cursor-pointer"
                          onClick={() => openEditModal(trip)}
                        >
                          <Pencil className="h-4 w-4" />
                          <span className="sr-only">Edit trip</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                          onClick={() => setTripToDelete(trip)}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="sr-only">Delete trip</span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Create / Edit Trip Dialog */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) closeFormModal();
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
                  className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="trip-route">Route</Label>
                <select
                  id="trip-route"
                  className="flex h-9 w-full rounded-md border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={formData.routeId}
                  onChange={(e) =>
                    setFormData({ ...formData, routeId: e.target.value })
                  }
                  required
                >
                  <option value="" disabled>
                    Select a route
                  </option>
                  {routes?.map((route: any) => (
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
                  className="flex h-9 w-full rounded-md border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={formData.busId}
                  onChange={(e) =>
                    setFormData({ ...formData, busId: e.target.value })
                  }
                  required
                >
                  <option value="" disabled>
                    Select a bus
                  </option>
                  {buses?.map((bus: any) => (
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
                      setFormError(null);
                      setFormData({ ...formData, departureTime: e.target.value });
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
                      setFormError(null);
                      setFormData({ ...formData, arrivalTime: e.target.value });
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
                    className="flex h-9 w-full rounded-md border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
          if (!open) setTripToDelete(null);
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
            deleteMutation.mutate(tripToDelete.id);
          }
        }}
      />
    </div>
  );
}
