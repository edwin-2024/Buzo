import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Bus, Search, Users } from "lucide-react";
import { toast } from "sonner";

import { driversApi } from "@/api/drivers";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function DriversPage() {
  const queryClient = useQueryClient();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<any>(null);
  const [driverToDelete, setDriverToDelete] = useState<any | null>(null);
  const [search, setSearch] = useState("");

  const [formData, setFormData] = useState({ email: "" });
  const [assignData, setAssignData] = useState({ busId: "" });

  const { data: drivers, isLoading } = useQuery({
    queryKey: ["drivers"],
    queryFn: driversApi.getAll,
  });

  const { data: buses } = useQuery({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  });

  const createMutation = useMutation({
    mutationFn: (newDriver: any) => driversApi.create(newDriver),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drivers"] });
      setIsAddOpen(false);
      setFormData({ email: "" });
      toast.success("Driver registered successfully");
    },
    onError: (error: any) => {
      toast.error(
        error.response?.data?.message ||
          "Failed to create driver. Ensure the email is valid."
      );
    },
  });

  const assignMutation = useMutation({
    mutationFn: (data: { id: string; busId: string }) =>
      driversApi.assignBus(data.id, data.busId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drivers"] });
      queryClient.invalidateQueries({ queryKey: ["buses"] });
      setIsAssignOpen(false);
      setSelectedDriver(null);
      setAssignData({ busId: "" });
      toast.success("Bus assigned to driver successfully");
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Failed to assign bus.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => driversApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drivers"] });
      queryClient.invalidateQueries({ queryKey: ["buses"] });
      setDriverToDelete(null);
      toast.success("Driver privileges removed");
    },
    onError: (error: any) =>
      toast.error(error?.response?.data?.message || "Failed to delete driver"),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({ email: formData.email.trim() });
  };

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedDriver && assignData.busId) {
      assignMutation.mutate({ id: selectedDriver.id, busId: assignData.busId });
    }
  };

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return drivers || [];
    return (drivers || []).filter(
      (driver: any) =>
        driver.user?.name?.toLowerCase().includes(q) ||
        driver.user?.email?.toLowerCase().includes(q) ||
        driver.assignedBus?.number?.toLowerCase().includes(q)
    );
  }, [drivers, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Fleet: Drivers</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Register fleet operators and assign drivers to active coaches.
          </p>
        </div>

        <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
          <DialogTrigger asChild>
            <Button className="self-start sm:self-auto">
              <Plus className="mr-2 h-4 w-4" /> Add Driver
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
                  onClick={() => setIsAddOpen(false)}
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

      {/* Search Toolbar */}
      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border/60">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search driver name, email, or assigned bus..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-xs bg-background/80"
          />
        </div>
        <span className="text-xs font-mono text-muted-foreground tabular-nums">
          {filteredDrivers.length}{" "}
          {filteredDrivers.length === 1 ? "driver" : "drivers"}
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
                      <Skeleton className="h-8 w-24 ml-auto" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredDrivers.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="h-28 text-center text-muted-foreground"
                  >
                    {drivers?.length === 0
                      ? "No drivers found."
                      : "No drivers match your search."}
                  </TableCell>
                </TableRow>
              ) : (
                filteredDrivers.map((driver: any) => (
                  <TableRow
                    key={driver.id}
                    className="hover:bg-secondary/40 border-b border-border/40 transition-colors"
                  >
                    <TableCell className="font-medium max-w-[200px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <Users className="h-4 w-4 text-primary shrink-0" />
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
                          className="bg-primary/10 text-primary border-primary/20 font-mono whitespace-nowrap"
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
                        className="h-8 text-xs cursor-pointer"
                        onClick={() => {
                          setSelectedDriver(driver);
                          setAssignData({
                            busId: driver.assignedBus?.id || "",
                          });
                          setIsAssignOpen(true);
                        }}
                      >
                        <Bus className="mr-1.5 h-3.5 w-3.5" />
                        Assign Bus
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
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

      {/* Assign Bus Dialog */}
      <Dialog
        open={isAssignOpen}
        onOpenChange={(open) => {
          if (!open && !assignMutation.isPending) {
            setIsAssignOpen(false);
            setSelectedDriver(null);
            setAssignData({ busId: "" });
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
                  className="flex h-9 w-full rounded-md border border-input bg-background text-foreground [&>option]:bg-background [&>option]:text-foreground px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={assignData.busId}
                  onChange={(e) => setAssignData({ busId: e.target.value })}
                  required
                >
                  <option value="" disabled>
                    Select a bus
                  </option>
                  {buses?.map((bus: any) => (
                    <option key={bus.id} value={bus.id}>
                      {bus.number} ({bus.capacity} seats)
                      {bus.driver && bus.driver.id !== selectedDriver?.id
                        ? ` - Assigned to ${bus.driver.user?.name || "another driver"}`
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAssignOpen(false)}
                disabled={assignMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={assignMutation.isPending}>
                {assignMutation.isPending ? "Assigning..." : "Assign Bus"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(driverToDelete)}
        onOpenChange={(open) => {
          if (!open) setDriverToDelete(null);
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
            deleteMutation.mutate(driverToDelete.id);
          }
        }}
      />
    </div>
  );
}
