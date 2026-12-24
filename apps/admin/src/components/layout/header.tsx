import { useEffect, useMemo, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import {
  Bell,
  Menu,
  ExternalLink,
  Radio,
  Search,
  Clock,
  AlertTriangle,
  Users,
  CheckCircle2,
  Coffee,
  ArrowRight,
  Compass,
  Ticket,
  Loader2,
} from "lucide-react"

import { bookingsApi } from "@/api/bookings"
import { driversApi } from "@/api/drivers"
import { busesApi } from "@/api/buses"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { useAuthStore } from "@/stores/auth.store"
import { useFleetStore } from "@/stores/fleet.store"
import { CommandPalette } from "@/components/command-palette"
import { DRIVER_PORTAL_URL, WEB_PORTAL_URL } from "@/lib/env"
import { getSafeInitials } from "@/lib/fare"
import { cn } from "@/lib/utils"
import { ModeToggle } from "./mode-toggle"

interface BookingSummary {
  id: string
  paymentStatus?: string
  createdAt?: string
  passenger?: { name?: string }
  seat?: { seatNumber?: number | string }
  trip?: { route?: { name?: string } }
}

interface DriverSummary {
  id: string
  assignedBusId?: string | null
  assignedBus?: { id?: string; number?: string } | null
  user?: { name?: string; email?: string }
}

interface BusSummary {
  id: string
  number: string
}

const ROUTE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/live-map": "Live Fleet Radar",
  "/trips": "Trips & Dispatch",
  "/bookings": "Passenger Bookings",
  "/buses": "Fleet Buses",
  "/drivers": "Drivers",
  "/routes": "Transit Routes",
  "/stops": "Stops & Stations",
}

export function Header({
  setIsSidebarOpen,
}: {
  setIsSidebarOpen: (v: boolean) => void
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)

  const isConnected = useFleetStore((state) => state.isConnected)
  const delayAlerts = useFleetStore((state) => state.delayAlerts)
  const breakAlerts = useFleetStore((state) => state.breakAlerts)
  const dismissedIds = useFleetStore((state) => state.dismissedIds)
  const dismissAlerts = useFleetStore((state) => state.dismissAlerts)
  const restoreDismissedAlerts = useFleetStore(
    (state) => state.restoreDismissedAlerts
  )

  const [commandOpen, setCommandOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const notifContainerRef = useRef<HTMLDivElement | null>(null)

  // Lazy-fetch alert summaries only when the notifications popover is opened.
  const { data: bookings, isFetching: bookingsFetching } = useQuery<BookingSummary[]>({
    queryKey: ["bookings"],
    queryFn: bookingsApi.getAll,
    enabled: notifOpen,
    staleTime: 20_000,
  })

  const { data: drivers, isFetching: driversFetching } = useQuery<DriverSummary[]>({
    queryKey: ["drivers"],
    queryFn: driversApi.getAll,
    enabled: notifOpen,
    staleTime: 30_000,
  })

  const { data: buses } = useQuery<BusSummary[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
    enabled: notifOpen,
    staleTime: 30_000,
  })

  // Tick every 30s while the popover is open so relative timestamps stay accurate.
  useEffect(() => {
    if (!notifOpen) return
    setNowMs(Date.now())
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [notifOpen])

  // Close notifications popover on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false)
    }
    window.addEventListener("mousedown", handlePointerDown)
    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("mousedown", handlePointerDown)
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [notifOpen])

  const busMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const b of buses ?? []) {
      map.set(b.id, b.number)
    }
    return map
  }, [buses])

  const notifications = useMemo(() => {
    const items: {
      id: string
      kind: "delay" | "break" | "hold" | "unassigned"
      title: string
      detail: string
      href: string
      meta?: string
    }[] = []

    for (const d of Object.values(delayAlerts)) {
      if (dismissedIds[d.id]) continue
      const busNumber = busMap.get(d.busId) || d.busId.slice(-6)
      items.push({
        id: d.id,
        kind: "delay",
        title: `Coach ${busNumber} delayed +${d.delayMinutes}m`,
        detail: d.reason || "Reported traffic delay",
        href: "/live-map",
        meta: new Date(d.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      })
    }

    for (const b of Object.values(breakAlerts)) {
      if (dismissedIds[b.id]) continue
      const busNumber = busMap.get(b.busId) || b.busId.slice(-6)
      items.push({
        id: b.id,
        kind: "break",
        title: `Coach ${busNumber} on driver rest break`,
        detail: b.reason || "Telemetry paused at rest stop",
        href: "/live-map",
        meta: new Date(b.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      })
    }

    const pendingHolds = (bookings ?? []).filter(
      (b) => b.paymentStatus === "PENDING"
    )
    for (const b of pendingHolds.slice(0, 4)) {
      const id = `hold:${b.id}`
      if (dismissedIds[id]) continue
      const createdMs = b.createdAt ? Date.parse(b.createdAt) : NaN
      const minsAgo = Number.isFinite(createdMs)
        ? Math.max(0, Math.floor((nowMs - createdMs) / 60_000))
        : NaN
      items.push({
        id,
        kind: "hold",
        title: `Pending hold: ${b.passenger?.name || "Passenger"} (Seat ${b.seat?.seatNumber ?? "?"})`,
        detail: b.trip?.route?.name || "Awaiting checkout settlement",
        href: "/bookings?status=PENDING",
        meta: Number.isFinite(minsAgo) ? `${minsAgo}m ago` : undefined,
      })
    }

    const unassignedDrivers = (drivers ?? []).filter(
      (d) => !d.assignedBusId && !d.assignedBus
    )
    for (const d of unassignedDrivers.slice(0, 4)) {
      const id = `driver:${d.id}`
      if (dismissedIds[id]) continue
      items.push({
        id,
        kind: "unassigned",
        title: `Unassigned driver: ${d.user?.name || "Driver"}`,
        detail: d.user?.email || "No coach currently assigned",
        href: "/drivers",
        meta: "Unassigned",
      })
    }

    return items
  }, [delayAlerts, breakAlerts, bookings, drivers, busMap, dismissedIds, nowMs])

  const totalPendingHolds = useMemo(
    () => (bookings ?? []).filter((b) => b.paymentStatus === "PENDING").length,
    [bookings]
  )

  const totalUnassignedDrivers = useMemo(
    () =>
      (drivers ?? []).filter((d) => !d.assignedBusId && !d.assignedBus).length,
    [drivers]
  )

  const dismissedCount = Object.keys(dismissedIds).length

  const pageTitle =
    ROUTE_TITLES[location.pathname] ??
    (location.pathname
      .substring(1)
      .split("-")
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ") ||
      "Dashboard")

  const initials = getSafeInitials(user?.name, "AD")

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center border-b border-border bg-background/92 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
      <div className="flex flex-1 items-center gap-3 justify-between min-w-0">
        {/* Left: Mobile Drawer Trigger + Breadcrumb / Active Route Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="Open sidebar"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="hidden sm:inline text-xs font-medium text-muted-foreground whitespace-nowrap">
              Buzo Control
            </span>
            <span
              className="hidden sm:inline text-xs text-muted-foreground/60"
              aria-hidden="true"
            >
              /
            </span>
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-foreground leading-none truncate">
              {pageTitle}
            </h1>
          </div>
        </div>

        {/* Right: Quick Jump, Socket Beacon, Portals, Theme, Alerts, Avatar */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="flex items-center gap-2 h-8 px-2.5 rounded-lg bg-secondary/70 hover:bg-secondary text-muted-foreground hover:text-foreground text-xs font-medium border border-border btn-tactile cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title="Open Command Palette (⌘K)"
            aria-label="Open quick jump command palette"
          >
            <Search className="w-3.5 h-3.5 text-primary-ink shrink-0" />
            <span className="hidden md:inline whitespace-nowrap">Quick Jump</span>
            <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-background text-xs font-mono leading-none border border-border text-muted-foreground">
              ⌘K
            </kbd>
          </button>

          {/* Live Telemetry Beacon */}
          <div
            className={cn(
              "hidden md:flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-xs font-semibold whitespace-nowrap",
              isConnected
                ? "bg-success/12 border-success/25 text-success"
                : "bg-secondary border-border text-muted-foreground"
            )}
            title={isConnected ? "Socket telemetry online" : "Socket telemetry standby"}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{isConnected ? "Live" : "Standby"}</span>
          </div>

          {/* Portal Links (icon-only below xl to prevent crowding at 1024px) */}
          <div className="hidden lg:flex items-center gap-1 border-l border-border pl-2">
            <a
              href={WEB_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              title="Open Passenger Web App"
              aria-label="Open Passenger Web App"
              className="h-8 px-2 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Ticket className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">Passenger</span>
              <ExternalLink className="hidden xl:inline w-3 h-3 opacity-70" aria-hidden="true" />
            </a>
            <a
              href={DRIVER_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              title="Open Driver Cockpit"
              aria-label="Open Driver Cockpit"
              className="h-8 px-2 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">Driver</span>
              <ExternalLink className="hidden xl:inline w-3 h-3 opacity-70" aria-hidden="true" />
            </a>
          </div>

          <ModeToggle className="h-8 w-8 rounded-lg" />

          {/* Notifications Bell Popover */}
          <div className="relative" ref={notifContainerRef}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-expanded={notifOpen}
              aria-haspopup="dialog"
              aria-label="View operational notifications"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative h-8 w-8 text-muted-foreground hover:text-foreground"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {notifications.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-amber-950 text-xs font-bold leading-none flex items-center justify-center tabular-nums shadow-xs ring-1 ring-background">
                  {notifications.length > 99 ? "99+" : notifications.length}
                </span>
              )}
            </Button>

            {notifOpen && (
              <div
                role="dialog"
                aria-label="Operations alerts"
                className="absolute right-0 mt-2 w-80 sm:w-96 origin-top-right rounded-xl border border-border bg-popover text-popover-foreground shadow-xl z-50 overflow-hidden animate-in fade-in-0 zoom-in-95 duration-150"
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-secondary/35">
                  <div className="min-w-0">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Operations Alerts
                    </h3>
                    <p className="text-xs text-muted-foreground tabular-nums mt-0.5 flex items-center gap-1.5">
                      {(bookingsFetching || driversFetching) && (
                        <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                      )}
                      <span>
                        {totalPendingHolds} pending holds • {totalUnassignedDrivers} unassigned
                      </span>
                    </p>
                  </div>
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        dismissAlerts(notifications.map((n) => n.id))
                      }}
                      className="text-xs font-semibold text-primary-ink hover:underline cursor-pointer shrink-0 ml-2"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-border/70 scrollbar-thin">
                  {notifications.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-2">
                      <CheckCircle2 className="w-7 h-7 text-success mx-auto" />
                      <p className="text-xs font-semibold text-foreground">
                        All corridors clear
                      </p>
                      <p className="text-xs text-muted-foreground">
                        No active delays, pending seat holds, or unassigned drivers.
                      </p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false)
                          navigate(item.href)
                        }}
                        className="w-full px-4 py-3 text-left row-hover-subtle transition-colors flex items-start gap-3 cursor-pointer btn-tactile"
                      >
                        <div
                          className={cn(
                            "mt-0.5 h-7 w-7 rounded-lg flex items-center justify-center shrink-0 border",
                            item.kind === "delay" &&
                              "bg-destructive/12 border-destructive/25 text-destructive-ink",
                            item.kind === "break" &&
                              "bg-warning/12 border-warning/25 text-warning",
                            item.kind === "hold" &&
                              "bg-warning/12 border-warning/25 text-warning",
                            item.kind === "unassigned" &&
                              "bg-primary/12 border-primary/25 text-primary-ink"
                          )}
                        >
                          {item.kind === "delay" && (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          {item.kind === "break" && (
                            <Coffee className="w-3.5 h-3.5" />
                          )}
                          {item.kind === "hold" && (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {item.kind === "unassigned" && (
                            <Users className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground truncate">
                              {item.title}
                            </span>
                            {item.meta && (
                              <Badge
                                variant="outline"
                                className="text-xs px-1.5 py-0 font-mono shrink-0 whitespace-nowrap tabular-nums"
                              >
                                {item.meta}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {item.detail}
                          </p>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-1" />
                      </button>
                    ))
                  )}
                </div>

                {dismissedCount > 0 && (
                  <div className="px-4 py-2 border-t border-border bg-secondary/25 text-center">
                    <button
                      type="button"
                      onClick={restoreDismissedAlerts}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Restore {dismissedCount} dismissed{" "}
                      {dismissedCount === 1 ? "alert" : "alerts"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Single Admin Avatar */}
          <div
            className="flex items-center gap-2 pl-1"
            title={`${user?.name || "Administrator"} (${user?.email || "Admin"})`}
          >
            <div className="h-8 w-8 shrink-0 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary-ink">
              {initials}
            </div>
            <span className="hidden xl:inline text-xs font-semibold text-foreground max-w-[120px] truncate">
              {user?.name || "Admin"}
            </span>
          </div>
        </div>
      </div>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </header>
  )
}
