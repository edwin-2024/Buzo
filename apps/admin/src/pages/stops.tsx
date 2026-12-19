import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, Pencil, Trash2, Search, MapPin } from "lucide-react"
import { toast } from "sonner"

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
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { QueryErrorState } from "@/components/ui/query-error-state"

interface StopRecord {
  id: string
  name: string
  latitude: number | string
  longitude: number | string
}

interface StopFormState {
  name: string
  latitude: string
  longitude: string
}

const EMPTY_FORM: StopFormState = { name: "", latitude: "", longitude: "" }

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string } } })
      .response
    if (resp?.data?.message) return resp.data.message
  }
  return fallback
}

export function StopsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialogMode, setDialogMode] = useState<"create" | "edit" | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<StopFormState>(EMPTY_FORM)
  const [stopToDelete, setStopToDelete] = useState<StopRecord | null>(null)

  const search = searchParams.get("q") ?? ""
  const setSearch = (value: string) => {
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
    data: stops,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<StopRecord[]>({
    queryKey: ["stops"],
    queryFn: stopsApi.getAll,
  })

  const closeFormModal = () => {
    setDialogMode(null)
    setEditingId(null)
    setFormData(EMPTY_FORM)
  }

  const openCreateModal = () => {
    setEditingId(null)
    setFormData(EMPTY_FORM)
    setDialogMode("create")
  }

  const openEditModal = (stop: StopRecord) => {
    setEditingId(stop.id)
    setFormData({
      name: stop.name || "",
      latitude: String(stop.latitude ?? ""),
      longitude: String(stop.longitude ?? ""),
    })
    setDialogMode("edit")
  }

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; latitude: number; longitude: number }) =>
      stopsApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stops"] })
      closeFormModal()
      toast.success("Stop created successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to create stop"))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string
      payload: { name: string; latitude: number; longitude: number }
    }) => stopsApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stops"] })
      queryClient.invalidateQueries({ queryKey: ["routes"] })
      closeFormModal()
      toast.success("Stop updated successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to update stop"))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => stopsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stops"] })
      setStopToDelete(null)
      toast.success("Stop deleted")
    },
    onError: (error) => {
      toast.error(
        getApiErrorMessage(
          error,
          "Failed to delete stop (ensure no routes reference it)"
        )
      )
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedName = formData.name.trim()
    const lat = parseFloat(formData.latitude)
    const lng = parseFloat(formData.longitude)

    if (trimmedName.length < 2) {
      toast.error("Stop name must be at least 2 characters")
      return
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      toast.error("Latitude must be between -90 and 90")
      return
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      toast.error("Longitude must be between -180 and 180")
      return
    }

    const payload = { name: trimmedName, latitude: lat, longitude: lng }
    if (dialogMode === "edit" && editingId) {
      updateMutation.mutate({ id: editingId, payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const filteredStops = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return stops ?? []
    return (stops ?? []).filter(
      (stop) =>
        stop.name?.toLowerCase().includes(q) ||
        String(stop.latitude).includes(q) ||
        String(stop.longitude).includes(q)
    )
  }, [stops, search])

  const isSubmitting = createMutation.isPending || updateMutation.isPending

  return (
    <div className="space-y-4">
      {/* Compact Single-Line Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl card-linear">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search stop name or coordinates..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>
          <span className="text-xs font-mono text-muted-foreground tabular-nums whitespace-nowrap">
            {filteredStops.length}{" "}
            {filteredStops.length === 1 ? "stop" : "stops"}
          </span>
        </div>

        <Button
          onClick={openCreateModal}
          className="self-start sm:self-auto shrink-0 btn-tactile"
        >
          <Plus className="mr-1.5 h-4 w-4" /> Add Stop
        </Button>
      </div>

      {isError ? (
        <QueryErrorState
          title="Unable to load transit stops"
          description="Could not retrieve boarding terminals and coordinates."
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
                        <Skeleton className="h-9 w-20 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredStops.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-28 text-center text-muted-foreground text-xs"
                    >
                      {stops?.length === 0
                        ? "No stops found."
                        : "No stops match your search."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredStops.map((stop) => (
                    <TableRow
                      key={stop.id}
                      className="row-hover-subtle border-b border-border/60 transition-colors"
                    >
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2 min-w-0">
                          <MapPin className="h-4 w-4 text-primary-ink shrink-0" />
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
                          title="Edit stop"
                          className="h-9 w-9 text-primary-ink hover:bg-primary/10 hover:text-primary-ink btn-tactile"
                          onClick={() => openEditModal(stop)}
                        >
                          <Pencil className="h-4 w-4" />
                          <span className="sr-only">Edit stop</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Delete stop"
                          className="h-9 w-9 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink btn-tactile"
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
      )}

      {/* Add / Edit Stop Dialog */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) closeFormModal()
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
          if (!open) setStopToDelete(null)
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
            deleteMutation.mutate(stopToDelete.id)
          }
        }}
      />
    </div>
  )
}
