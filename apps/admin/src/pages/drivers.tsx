import { useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2, Bus, Search, Users, AlertTriangle } from "lucide-react"
import { toast } from "sonner"

import { driversApi } from "@/api/drivers"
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
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { QueryErrorState } from "@/components/ui/query-error-state"

interface DriverRecord {
  id: string
  user?: { name?: string; email?: string }
  assignedBus?: { id: string; number: string } | null
}

interface BusOption {
  id: string
  number: string
  capacity: number
  driver?: { id: string; user?: { name?: string } } | null
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string } } })
      .response
    if (resp?.data?.message) return resp.data.message
  }
  return fallback
}

export function DriversPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isAssignOpen, setIsAssignOpen] = useState(false)
  const [selectedDriver, setSelectedDriver] = useState<DriverRecord | null>(
    null
  )
  const [driverToDelete, setDriverToDelete] = useState<DriverRecord | null>(
    null
  )

  const [formData, setFormData] = useState({ email: "" })
  const [assignData, setAssignData] = useState({ busId: "" })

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
    data: drivers,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery<DriverRecord[]>({
    queryKey: ["drivers"],
    queryFn: driversApi.getAll,
  })

  const { data: buses } = useQuery<BusOption[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  })

  const createMutation = useMutation({
    mutationFn: (newDriver: { email: string }) => driversApi.create(newDriver),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drivers"] })
      setIsAddOpen(false)
      setFormData({ email: "" })
      toast.success("Driver registered successfully")
    },
    onError: (error) => {
      toast.error(
        getApiErrorMessage(
          error,
          "Failed to create driver. Ensure the email is valid."
        )
      )
    },
  })

  const assignMutation = useMutation({
    mutationFn: (data: { id: string; busId: string }) =>
      driversApi.assignBus(data.id, data.busId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drivers"] })
      queryClient.invalidateQueries({ queryKey: ["buses"] })
      setIsAssignOpen(false)
      setSelectedDriver(null)
      setAssignData({ busId: "" })
      toast.success("Bus assigned to driver successfully")
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, "Failed to assign bus."))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => driversApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drivers"] })
      queryClient.invalidateQueries({ queryKey: ["buses"] })
      setDriverToDelete(null)
      toast.success("Driver privileges removed")
    },
    onError: (error) =>
      toast.error(getApiErrorMessage(error, "Failed to delete driver")),
  })

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    createMutation.mutate({ email: formData.email.trim() })
  }

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedDriver && assignData.busId) {
      assignMutation.mutate({ id: selectedDriver.id, busId: assignData.busId })
    }
  }

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return drivers ?? []
    return (drivers ?? []).filter(
      (driver) =>
        driver.user?.name?.toLowerCase().includes(q) ||
        driver.user?.email?.toLowerCase().includes(q) ||
        driver.assignedBus?.number?.toLowerCase().includes(q)
    )
  }, [drivers, search])

  const selectedBusConflict = useMemo(() => {
    if (!assignData.busId || !selectedDriver) return null
    const targetBus = (buses ?? []).find((b) => b.id === assignData.busId)
    if (targetBus?.driver && targetBus.driver.id !== selectedDriver.id) {
      return {
        busNumber: targetBus.number,
        driverName: targetBus.driver.user?.name || "another driver",
      }
    }
    return null
  }, [buses, assignData.busId, selectedDriver])

  return (
    <div className="space-y-4">
      {/* Compact Single-Line Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl card-linear">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search driver name, email, or assigned bus..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>
          <span className="text-xs font-mono text-muted-foreground tabular-nums whitespace-nowrap">
            {filteredDrivers.length}{" "}
            {filteredDrivers.length === 1 ? "driver" : "drivers"}
          </span>
        </div>

        <Dialog
          open={isAddOpen}
          onOpenChange={(open) => {
            if (!open && createMutation.isPending) return
            setIsAddOpen(open)
            if (!open) setFormData({ email: "" })
          }}
        >
          <DialogTrigger asChild>
            <Button className="self-start sm:self-auto shrink-0 btn-tactile">
              <Plus className="mr-1.5 h-4 w-4" /> Add Driver
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Register New Driver</DialogTitle>
              <DialogDescription>
                Promote an existing user to a driver.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate}>
              <div className="grid gap-4 py-4">
                <div className="grid gap-2">
                  <Label htmlFor="driver-email">Email Address</Label>
                  <Input
                    id="driver-email"
                    type="email"
                    value={formData.email}
                    onChange={(e) =>
                      setFormData({ ...formData, email: e.target.value })
                    }
                    placeholder="driver@buzo.com"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Must be an existing user&apos;s registered email.
                  </p>
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setIsAddOpen(false)
                    setFormData({ email: "" })
                  }}
                  disabled={createMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending
                    ? "Registering..."
                    : "Register Driver"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isError ? (
        <QueryErrorState
          title="Unable to load drivers"
          description="Could not retrieve fleet drivers from the server."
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
                    Email
                  </TableHead>
                  <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Assigned Bus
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
                        <Skeleton className="h-4 w-[200px]" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-[100px]" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Skeleton className="h-9 w-28 ml-auto" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredDrivers.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-28 text-center text-muted-foreground text-xs"
                    >
                      {drivers?.length === 0
                        ? "No drivers found."
                        : "No drivers match your search."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredDrivers.map((driver) => (
                    <TableRow
                      key={driver.id}
                      className="row-hover-subtle border-b border-border/60 transition-colors"
                    >
                      <TableCell className="font-medium max-w-[200px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <Users className="h-4 w-4 text-primary-ink shrink-0" />
                          <span
                            className="font-semibold text-foreground truncate"
                            title={driver.user?.name || "Driver"}
                          >
                            {driver.user?.name || "Driver"}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <span
                          className="text-xs text-muted-foreground block truncate"
                          title={driver.user?.email || ""}
                        >
                          {driver.user?.email || "No email"}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {driver.assignedBus ? (
                          <Badge
                            variant="outline"
                            className="bg-primary/10 text-primary-ink border-primary/25 font-mono whitespace-nowrap"
                          >
                            {driver.assignedBus.number}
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
                          size="sm"
                          title="Assign coach to driver"
                          className="h-9 px-3 text-xs font-semibold btn-tactile"
                          onClick={() => {
                            setSelectedDriver(driver)
                            setAssignData({
                              busId: driver.assignedBus?.id || "",
                            })
                            setIsAssignOpen(true)
                          }}
                        >
                          <Bus className="mr-1.5 h-3.5 w-3.5" />
                          Assign Bus
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          title="Remove driver privileges"
                          className="h-9 w-9 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink btn-tactile"
                          onClick={() => setDriverToDelete(driver)}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="sr-only">Delete driver</span>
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

      {/* Assign Bus Dialog */}
      <Dialog
        open={isAssignOpen}
        onOpenChange={(open) => {
          if (!open && !assignMutation.isPending) {
            setIsAssignOpen(false)
            setSelectedDriver(null)
            setAssignData({ busId: "" })
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Assign Bus to {selectedDriver?.user?.name || "Driver"}
            </DialogTitle>
            <DialogDescription>
              Select a coach for this driver to operate.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAssign}>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="assign-bus-id">Bus</Label>
                <select
                  id="assign-bus-id"
                  className="flex h-9 w-full rounded-lg border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={assignData.busId}
                  onChange={(e) => setAssignData({ busId: e.target.value })}
                  required
                >
                  <option value="" disabled>
                    Select a bus
                  </option>
                  {buses?.map((bus) => (
                    <option key={bus.id} value={bus.id}>
                      {bus.number} ({bus.capacity} seats)
                      {bus.driver && bus.driver.id !== selectedDriver?.id
                        ? ` — Assigned to ${bus.driver.user?.name || "another driver"}`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              {selectedBusConflict && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-warning/35 bg-warning/12 px-3 py-2.5 text-xs text-warning"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      Coach assignment conflict
                    </div>
                    <p className="text-foreground/85 leading-relaxed">
                      <span className="font-mono font-semibold">
                        {selectedBusConflict.busNumber}
                      </span>{" "}
                      is currently assigned to{" "}
                      <strong>{selectedBusConflict.driverName}</strong>.
                      Confirming will reassign it to{" "}
                      <strong>{selectedDriver?.user?.name || "this driver"}</strong>.
                    </p>
                  </div>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsAssignOpen(false)
                  setSelectedDriver(null)
                  setAssignData({ busId: "" })
                }}
                disabled={assignMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={assignMutation.isPending}>
                {assignMutation.isPending
                  ? "Assigning..."
                  : selectedBusConflict
                    ? "Reassign Bus"
                    : "Assign Bus"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(driverToDelete)}
        onOpenChange={(open) => {
          if (!open) setDriverToDelete(null)
        }}
        variant="destructive"
        title="Remove Driver Privileges"
        description={
          driverToDelete ? (
            <span>
              Remove driver privileges from{" "}
              <strong className="text-foreground">
                {driverToDelete.user?.name || "this driver"}
              </strong>{" "}
              ({driverToDelete.user?.email})? Any currently assigned bus will be
              unlinked.
            </span>
          ) : null
        }
        confirmLabel="Remove Driver"
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (driverToDelete) {
            deleteMutation.mutate(driverToDelete.id)
          }
        }}
      />
    </div>
  )
}
