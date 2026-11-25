import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { io } from "socket.io-client";
import {
  Bell,
  Menu,
  ExternalLink,
  Radio,
  Search,
  ShieldCheck,
  Clock,
  AlertTriangle,
  Users,
  CheckCircle2,
  Coffee,
  ArrowRight,
} from "lucide-react";

import { bookingsApi } from "@/api/bookings";
import { driversApi } from "@/api/drivers";
import { busesApi } from "@/api/buses";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuthStore } from "@/stores/auth.store";
import { CommandPalette } from "@/components/command-palette";
import {
  API_SOCKET_URL,
  DRIVER_PORTAL_URL,
  WEB_PORTAL_URL,
  getSafeInitials,
} from "@/lib/fare";
import { cn } from "@/lib/utils";
import { ModeToggle } from "./mode-toggle";

interface DelayAlert {
  busId: string;
  delayMinutes: number;
  reason?: string;
  timestamp: string;
}

interface BreakAlert {
  busId: string;
  onBreak: boolean;
  reason?: string;
  timestamp: string;
}

export function Header({
  setIsSidebarOpen,
}: {
  setIsSidebarOpen: (v: boolean) => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);

  const [commandOpen, setCommandOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [delayAlerts, setDelayAlerts] = useState<Record<string, DelayAlert>>({});
  const [breakAlerts, setBreakAlerts] = useState<Record<string, BreakAlert>>({});
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const { data: bookings } = useQuery({
    queryKey: ["bookings"],
    queryFn: bookingsApi.getAll,
    staleTime: 20_000,
  });

  const { data: drivers } = useQuery({
    queryKey: ["drivers"],
    queryFn: driversApi.getAll,
    staleTime: 30_000,
  });

  const { data: buses } = useQuery({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
    staleTime: 30_000,
  });

  // Lightweight Socket.IO listener for active delays / breaks & live telemetry status
  useEffect(() => {
    if (!token) return;

    const socket = io(API_SOCKET_URL, {
      auth: { token },
      reconnectionAttempts: 5,
    });

    const onConnect = () => {
      setIsSocketConnected(true);
      socket.emit("fleet:join");
    };
    const onDisconnect = () => setIsSocketConnected(false);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onDisconnect);
    if (socket.connected) onConnect();

    socket.on(
      "bus:delay",
      (data: { busId: string; delayMinutes: number; reason?: string; timestamp?: string }) => {
        if (!data?.busId) return;
        setDelayAlerts((prev) => {
          const next = { ...prev };
          if (data.delayMinutes <= 0) {
            delete next[data.busId];
          } else {
            next[data.busId] = {
              busId: data.busId,
              delayMinutes: data.delayMinutes,
              reason: data.reason,
              timestamp: data.timestamp || new Date().toISOString(),
            };
          }
          return next;
        });
      }
    );

    socket.on(
      "bus:break",
      (data: { busId: string; onBreak: boolean; reason?: string; timestamp?: string }) => {
        if (!data?.busId) return;
        setBreakAlerts((prev) => {
          const next = { ...prev };
          if (!data.onBreak) {
            delete next[data.busId];
          } else {
            next[data.busId] = {
              busId: data.busId,
              onBreak: true,
              reason: data.reason,
              timestamp: data.timestamp || new Date().toISOString(),
            };
          }
          return next;
        });
      }
    );

    return () => {
      socket.emit("fleet:leave");
      socket.disconnect();
    };
  }, [token]);

  // Close notifications popover on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [notifOpen]);

  const busMap = useMemo(() => {
    const map = new Map<string, string>();
    (buses || []).forEach((b: any) => {
      map.set(b.id, b.number);
    });
    return map;
  }, [buses]);

  const notifications = useMemo(() => {
    const items: {
      id: string;
      kind: "delay" | "break" | "hold" | "unassigned";
      title: string;
      detail: string;
      href: string;
      meta?: string;
    }[] = [];

    Object.values(delayAlerts).forEach((d) => {
      const id = `delay-${d.busId}-${d.timestamp}`;
      if (dismissedIds.has(id)) return;
      const busNumber = busMap.get(d.busId) || d.busId.slice(-6);
      items.push({
        id,
        kind: "delay",
        title: `Coach ${busNumber} delayed +${d.delayMinutes}m`,
        detail: d.reason || "Reported traffic delay",
        href: "/live-map",
        meta: new Date(d.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    });

    Object.values(breakAlerts).forEach((b) => {
      const id = `break-${b.busId}-${b.timestamp}`;
      if (dismissedIds.has(id)) return;
      const busNumber = busMap.get(b.busId) || b.busId.slice(-6);
      items.push({
        id,
        kind: "break",
        title: `Coach ${busNumber} on driver rest break`,
        detail: b.reason || "Telemetry paused at rest stop",
        href: "/live-map",
        meta: new Date(b.timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
    });

    const pendingHolds = (bookings || []).filter(
      (b: any) => b.paymentStatus === "PENDING"
    );
    pendingHolds.slice(0, 4).forEach((b: any) => {
      const id = `hold-${b.id}`;
      if (dismissedIds.has(id)) return;
      const minsAgo = Math.max(
        0,
        Math.floor((Date.now() - new Date(b.createdAt).getTime()) / 60000)
      );
      items.push({
        id,
        kind: "hold",
        title: `Pending hold: ${b.passenger?.name || "Passenger"} (Seat ${b.seat?.seatNumber ?? "?"})`,
        detail: b.trip?.route?.name || "Awaiting checkout settlement",
        href: "/bookings",
        meta: Number.isFinite(minsAgo) ? `${minsAgo}m ago` : undefined,
      });
    });

    const unassignedDrivers = (drivers || []).filter(
      (d: any) => !d.assignedBusId && !d.assignedBus
    );
    unassignedDrivers.slice(0, 4).forEach((d: any) => {
      const id = `driver-${d.id}`;
      if (dismissedIds.has(id)) return;
      items.push({
        id,
        kind: "unassigned",
        title: `Unassigned driver: ${d.user?.name || "Driver"}`,
        detail: d.user?.email || "No coach currently assigned",
        href: "/drivers",
        meta: "Action needed",
      });
    });

    return items;
  }, [delayAlerts, breakAlerts, bookings, drivers, busMap, dismissedIds]);

  const totalPendingHolds = useMemo(
    () =>
      (bookings || []).filter((b: any) => b.paymentStatus === "PENDING").length,
    [bookings]
  );

  const totalUnassignedDrivers = useMemo(
    () =>
      (drivers || []).filter((d: any) => !d.assignedBusId && !d.assignedBus)
        .length,
    [drivers]
  );

  // Create a readable title from pathname
  const getPageTitle = () => {
    const path = location.pathname;
    if (path === "/") return "Dashboard";
    return path
      .substring(1)
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  };

  const initials = getSafeInitials(user?.name, "AD");

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-x-4 border-b border-border/60 bg-background/85 px-4 shadow-xs backdrop-blur-md sm:gap-x-6 sm:px-6 lg:px-8">
      <div className="flex flex-1 items-center gap-x-4 lg:gap-x-6 justify-between min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0"
            onClick={() => setIsSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
            <span className="sr-only">Open sidebar</span>
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-foreground leading-none truncate">
              {getPageTitle()}
            </h1>
            <p className="text-[11px] text-muted-foreground mt-0.5 hidden sm:block truncate">
              Buzo Fleet Operations & Control
            </p>
          </div>
        </div>

        <div className="flex items-center gap-x-2.5 sm:gap-x-3.5 shrink-0">
          {/* Quick Command Palette Trigger */}
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-secondary/60 hover:bg-secondary text-muted-foreground hover:text-foreground text-xs font-mono border border-border/70 transition-[transform,background-color,border-color,color] duration-150 ease-out cursor-pointer shadow-2xs hover:border-primary/40 active:scale-[0.97]"
            title="Open Command Palette (⌘K)"
          >
            <Search className="w-3.5 h-3.5 text-primary" />
            <span className="hidden md:inline">Quick Jump</span>
            <kbd className="px-1.5 py-0.5 rounded bg-background text-[10px] font-mono border border-border/80 text-muted-foreground">
              ⌘K
            </kbd>
          </button>

          {/* Live System Beacon */}
          <div
            className={cn(
              "hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap",
              isSocketConnected
                ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                : "bg-secondary/70 border-border text-muted-foreground"
            )}
          >
            <Radio
              className={cn(
                "w-3 h-3",
                isSocketConnected && "animate-pulse"
              )}
            />
            <span>
              {isSocketConnected ? "Telemetry Online" : "Telemetry Standby"}
            </span>
          </div>

          {/* Quick jump to Passenger & Driver apps */}
          <div className="hidden lg:flex items-center gap-1.5 border-l border-border/60 pl-3">
            <a
              href={WEB_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-muted-foreground hover:text-foreground font-medium flex items-center gap-1 px-2.5 py-1 rounded-md hover:bg-secondary/60 transition-colors whitespace-nowrap"
            >
              Passenger App <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
            <a
              href={DRIVER_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-muted-foreground hover:text-foreground font-medium flex items-center gap-1 px-2.5 py-1 rounded-md hover:bg-secondary/60 transition-colors whitespace-nowrap"
            >
              Driver Cockpit <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
          </div>

          <ModeToggle />

          {/* Notifications Bell + Live Operational Popover */}
          <div className="relative" ref={notifContainerRef}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-expanded={notifOpen}
              aria-haspopup="true"
              aria-label="View operational notifications"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative text-muted-foreground hover:text-foreground"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {notifications.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                  {notifications.length > 99 ? "99+" : notifications.length}
                </span>
              )}
            </Button>

            {notifOpen && (
              <div
                role="dialog"
                aria-label="Operations alerts"
                className="absolute right-0 mt-2 w-80 sm:w-96 origin-top-right rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl z-50 overflow-hidden animate-in fade-in-0 zoom-in-95 duration-150"
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 bg-secondary/30">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Operations Alerts
                    </h3>
                    <p className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                      {totalPendingHolds} pending holds • {totalUnassignedDrivers} unassigned drivers
                    </p>
                  </div>
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDismissedIds(new Set(notifications.map((n) => n.id)));
                      }}
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Clear shown
                    </button>
                  )}
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-border/50">
                  {notifications.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-2">
                      <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                      <p className="text-xs font-semibold text-foreground">
                        All corridors clear
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        No active delays, pending seat holds, or unassigned drivers.
                      </p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate(item.href);
                        }}
                        className="w-full px-4 py-3 text-left hover:bg-secondary/50 transition-colors flex items-start gap-3 cursor-pointer"
                      >
                        <div
                          className={cn(
                            "mt-0.5 h-7 w-7 rounded-lg flex items-center justify-center shrink-0 border",
                            item.kind === "delay" &&
                              "bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400",
                            item.kind === "break" &&
                              "bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400",
                            item.kind === "hold" &&
                              "bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400",
                            item.kind === "unassigned" &&
                              "bg-primary/10 border-primary/20 text-primary"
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
                                className="text-[10px] px-1.5 py-0 font-mono shrink-0 whitespace-nowrap tabular-nums"
                              >
                                {item.meta}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {item.detail}
                          </p>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-1" />
                      </button>
                    ))
                  )}
                </div>

                {dismissedIds.size > 0 && (
                  <div className="px-4 py-2 border-t border-border/60 bg-secondary/20 text-center">
                    <button
                      type="button"
                      onClick={() => setDismissedIds(new Set())}
                      className="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Restore dismissed alerts
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* User profile avatar */}
          <div className="flex items-center gap-2.5 pl-1">
            <div className="h-8 w-8 shrink-0 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary shadow-xs">
              {initials}
            </div>
            <div className="hidden sm:block text-left min-w-0">
              <div className="text-xs font-bold text-foreground leading-tight flex items-center gap-1 max-w-[140px] truncate">
                <span className="truncate">{user?.name || "Administrator"}</span>
                <ShieldCheck className="w-3 h-3 text-primary shrink-0" />
              </div>
              <div className="text-[10px] text-muted-foreground font-mono leading-tight">
                Admin Level 1
              </div>
            </div>
          </div>
        </div>
      </div>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </header>
  );
}
