import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, MapPin } from "lucide-react";
import { toast } from "sonner";

import { stopsApi } from "@/api/stops";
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface StopFormState {
  name: string;
  latitude: string;
  longitude: string;
}

const EMPTY_FORM: StopFormState = { name: "", latitude: "", longitude: "" };

export function StopsPage() {
  const queryClient = useQueryClient();
  const [dialogMode, setDialogMode] = useState<"create" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<StopFormState>(EMPTY_FORM);
  const [search, setSearch] = useState("");
  const [stopToDelete, setStopToDelete] = useState<any | null>(null);

  const { data: stops, isLoading } = useQuery({
    queryKey: ["stops"],
    queryFn: stopsApi.getAll,
  });

  const closeFormModal = () => {
    setDialogMode(null);
    setEditingId(null);
    setFormData(EMPTY_FORM);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setDialogMode("create");
  };

  const openEditModal = (stop: any) => {
    setEditingId(stop.id);
    setFormData({
      name: stop.name || "",
      latitude: String(stop.latitude ?? ""),
      longitude: String(stop.longitude ?? ""),
    });
    setDialogMode("edit");
  };

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; latitude: number; longitude: number }) =>
      stopsApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stops"] });
      closeFormModal();
      toast.success("Stop created successfully");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Failed to create stop");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { name: string; latitude: number; longitude: number };
    }) => stopsApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stops"] });
      queryClient.invalidateQueries({ queryKey: ["routes"] });
      closeFormModal();
      toast.success("Stop updated successfully");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Failed to update stop");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => stopsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stops"] });
      setStopToDelete(null);
      toast.success("Stop deleted");
    },
    onError: (error: any) => {
      toast.error(
        error.response?.data?.message ||
          "Failed to delete stop (ensure no routes reference it)"
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const lat = parseFloat(formData.latitude);
    const lng = parseFloat(formData.longitude);

    if (trimmedName.length < 2) {
      toast.error("Stop name must be at least 2 characters");
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      toast.error("Latitude must be between -90 and 90");
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      toast.error("Longitude must be between -180 and 180");
      return;
    }

    const payload = { name: trimmedName, latitude: lat, longitude: lng };
    if (dialogMode === "edit" && editingId) {
      updateMutation.mutate({ id: editingId, payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const filteredStops = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stops || [];
    return (stops || []).filter(
      (stop: any) =>
        stop.name?.toLowerCase().includes(q) ||
        String(stop.latitude).includes(q) ||
        String(stop.longitude).includes(q)
    );
  }, [stops, search]);

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Stops</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage boarding terminals and GPS coordinate waypoints.
          </p>
        </div>

        <Button onClick={openCreateModal} className="self-start sm:self-auto">
          <Plus className="mr-2 h-4 w-4" /> Add Stop
        </Button>
      </div>

      {/* Search Toolbar */}
      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border/60">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search stop name or coordinates..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-xs bg-background/80"
          />
        </div>
        <span className="text-xs font-mono text-muted-foreground tabular-nums">
          {filteredStops.length} {filteredStops.length === 1 ? "stop" : "stops"}
        </span>
      </div>

      <div className="rounded-xl card-linear overflow-hidden shadow-xs tabular-nums">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent border-b border-border/60 bg-secondary/30">
                <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Name
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Latitude
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Longitude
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
                      <Skeleton className="h-4 w-[200px]" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-[100px]" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-[100px]" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="h-8 w-16 ml-auto" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredStops.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="h-28 text-center text-muted-foreground"
                  >
                    {stops?.length === 0
                      ? "No stops found."
                      : "No stops match your search."}
                  </TableCell>
                </TableRow>
              ) : (
                filteredStops.map((stop: any) => (
                  <TableRow
                    key={stop.id}
                    className="hover:bg-secondary/40 border-b border-border/40 transition-colors"
                  >
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin className="h-4 w-4 text-primary shrink-0" />
                        <span className="font-semibold text-foreground truncate">
                          {stop.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {Number(stop.latitude).toFixed(5)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {Number(stop.longitude).toFixed(5)}
                    </TableCell>
                    <TableCell className="text-right space-x-1 whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-primary hover:bg-primary/10 hover:text-primary cursor-pointer"
                        onClick={() => openEditModal(stop)}
                      >
                        <Pencil className="h-4 w-4" />
                        <span className="sr-only">Edit stop</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                        onClick={() => setStopToDelete(stop)}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="sr-only">Delete stop</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Add / Edit Stop Dialog */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) closeFormModal();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialogMode === "edit" ? "Edit Stop" : "Add New Stop"}
            </DialogTitle>
            <DialogDescription>
              {dialogMode === "edit"
                ? "Update terminal name or GPS coordinates."
                : "Create a new bus stop location."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="stop-name">Name</Label>
                <Input
                  id="stop-name"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  placeholder="e.g. Majestic Station"
                  minLength={2}
                  maxLength={100}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="stop-lat">Latitude</Label>
                  <Input
                    id="stop-lat"
                    type="number"
                    step="any"
                    min="-90"
                    max="90"
                    value={formData.latitude}
                    onChange={(e) =>
                      setFormData({ ...formData, latitude: e.target.value })
                    }
                    placeholder="12.9716"
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="stop-lng">Longitude</Label>
                  <Input
                    id="stop-lng"
                    type="number"
                    step="any"
                    min="-180"
                    max="180"
                    value={formData.longitude}
                    onChange={(e) =>
                      setFormData({ ...formData, longitude: e.target.value })
                    }
                    placeholder="77.5946"
                    required
                  />
                </div>
              </div>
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
                    ? "Saving..."
                    : "Creating..."
                  : dialogMode === "edit"
                    ? "Save Changes"
                    : "Create Stop"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(stopToDelete)}
        onOpenChange={(open) => {
          if (!open) setStopToDelete(null);
        }}
        variant="destructive"
        title="Delete Transit Stop"
        description={
          stopToDelete ? (
            <span>
              Delete stop{" "}
              <strong className="text-foreground">{stopToDelete.name}</strong> (
              {Number(stopToDelete.latitude).toFixed(4)},{" "}
              {Number(stopToDelete.longitude).toFixed(4)})?
            </span>
          ) : null
        }
        confirmLabel="Delete Stop"
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (stopToDelete) {
            deleteMutation.mutate(stopToDelete.id);
          }
        }}
      />
    </div>
  );
}
