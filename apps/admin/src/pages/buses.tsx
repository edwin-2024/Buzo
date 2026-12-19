import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, Pencil, Trash2, Search, Bus } from "lucide-react"
import { toast } from "sonner"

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

interface BusRecord {
  id: string
  number: string
  capacity: number
  driver?: {
    id?: string
    user?: { name?: string; email?: string }
  } | null
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string } } })
      .response
    if (resp?.data?.message) return resp.data.message
  }
  return fallback
}

export function BusesPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialogMode, setDialogMode] = useState<"create" | "edit" | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState({ number: "", capacity: "" })
  const [busToDelete, setBusToDelete] = useState<BusRecord | null>(null)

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
    data: buses,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<BusRecord[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  })

  const closeModal = () => {
    setDialogMode(null)
    setEditingId(null)
    setFormData({ number: "", capacity: "" })
  }

  const openCreateModal = () => {
    setEditingId(null)
    setFormData({ number: "", capacity: "" })
    setDialogMode("create")
  }

  const openEditModal = (bus: BusRecord) => {
    setEditingId(bus.id)
    setFormData({
      number: bus.number || "",
      capacity: String(bus.capacity ?? ""),
    })
    setDialogMode("edit")
  }

  const createMutation = useMutation({
    mutationFn: (payload: { number: string; capacity: number }) =>
      busesApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["buses"] })
      closeModal()
      toast.success("Bus created successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to create bus"))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string
      payload: { number: string; capacity: number }
    }) => busesApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["buses"] })
      queryClient.invalidateQueries({ queryKey: ["drivers"] })
      closeModal()
      toast.success("Bus updated successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to update bus"))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => busesApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["buses"] })
      queryClient.invalidateQueries({ queryKey: ["drivers"] })
      setBusToDelete(null)
      toast.success("Bus deleted")
    },
    onError: (error) => {
      toast.error(
        getApiErrorMessage(
          error,
          "Failed to delete bus (ensure no active trips reference it)"
        )
      )
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const number = formData.number.trim()
    const capacity = parseInt(formData.capacity, 10)

    if (!number) {
      toast.error("Bus registration number is required")
      return
    }
    if (!Number.isFinite(capacity) || capacity < 1 || capacity > 100) {
      toast.error("Seating capacity must be between 1 and 100")
      return
    }

    const payload = { number, capacity }
    if (dialogMode === "edit" && editingId) {
      updateMutation.mutate({ id: editingId, payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return buses ?? []
    return (buses ?? []).filter(
      (bus) =>
        bus.number?.toLowerCase().includes(q) ||
        String(bus.capacity).includes(q) ||
        bus.driver?.user?.name?.toLowerCase().includes(q) ||
        bus.driver?.user?.email?.toLowerCase().includes(q)
    )
  }, [buses, search])

  const isSubmitting = createMutation.isPending || updateMutation.isPending

  return (
    <div className="space-y-4">
      {/* Compact Single-Line Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl card-linear">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search bus number, capacity, or driver..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>
          <span className="text-xs font-mono text-muted-foreground tabular-nums whitespace-nowrap">
            {filteredBuses.length}{" "}
            {filteredBuses.length === 1 ? "coach" : "coaches"}
          </span>
        </div>

        <Button
          onClick={openCreateModal}
          className="self-start sm:self-auto shrink-0 btn-tactile"
        >
          <Plus className="mr-1.5 h-4 w-4" /> Add Bus
        </Button>
      </div>

      {isError ? (
        <QueryErrorState
          title="Unable to load fleet coaches"
          description="Could not retrieve registered buses from the server."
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
                    Bus Number
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Capacity
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Assigned Driver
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
                        <Skeleton className="h-4 w-[70px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[150px]" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Skeleton className="h-9 w-20 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredBuses.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-28 text-center text-muted-foreground text-xs"
                    >
                      {buses?.length === 0
                        ? "No buses found in fleet."
                        : "No buses match your search."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredBuses.map((bus) => (
                    <TableRow
                      key={bus.id}
                      className="row-hover-subtle border-b border-border/60 transition-colors"
                    >
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <Bus className="h-4 w-4 text-primary-ink shrink-0" />
                          <span className="font-mono font-semibold text-foreground">
                            {bus.number}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {bus.capacity} {bus.capacity === 1 ? "seat" : "seats"}
                      </TableCell>
                      <TableCell>
                        {bus.driver ? (
                          <Badge variant="outline" className="whitespace-nowrap">
                            {bus.driver.user?.name || "Driver"}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-xs italic">
                            Unassigned
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-1 whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit bus"
                          className="h-9 w-9 text-primary-ink hover:bg-primary/10 hover:text-primary-ink btn-tactile"
                          onClick={() => openEditModal(bus)}
                        >
                          <Pencil className="h-4 w-4" />
                          <span className="sr-only">Edit bus</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Delete bus"
                          className="h-9 w-9 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink btn-tactile"
                          onClick={() => setBusToDelete(bus)}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="sr-only">Delete bus</span>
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

      {/* Add / Edit Bus Modal */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) closeModal()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialogMode === "edit" ? "Edit Bus" : "Add New Bus"}
            </DialogTitle>
            <DialogDescription>
              {dialogMode === "edit"
                ? "Update bus registration number or capacity."
                : "Register a new bus into the system fleet."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="bus-number">Bus Number (Registration)</Label>
                <Input
                  id="bus-number"
                  value={formData.number}
                  onChange={(e) =>
                    setFormData({ ...formData, number: e.target.value })
                  }
                  placeholder="e.g. KA-01-AB-1234"
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="bus-capacity">Seating Capacity</Label>
                <Input
                  id="bus-capacity"
                  type="number"
                  min="1"
                  max="100"
                  value={formData.capacity}
                  onChange={(e) =>
                    setFormData({ ...formData, capacity: e.target.value })
                  }
                  placeholder="40"
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeModal}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting
                  ? dialogMode === "edit"
                    ? "Updating..."
                    : "Creating..."
                  : dialogMode === "edit"
                    ? "Update Bus"
                    : "Create Bus"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(busToDelete)}
        onOpenChange={(open) => {
          if (!open) setBusToDelete(null)
        }}
        variant="destructive"
        title="Delete Bus from Fleet"
        description={
          busToDelete ? (
            <span>
              Delete coach{" "}
              <strong className="font-mono text-foreground">
                {busToDelete.number}
              </strong>{" "}
              ({busToDelete.capacity} seats)?
            </span>
          ) : null
        }
        confirmLabel="Delete Bus"
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (busToDelete) {
            deleteMutation.mutate(busToDelete.id)
          }
        }}
      />
    </div>
  )
}
