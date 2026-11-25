import { useEffect } from "react";
import { NavLink } from "react-router-dom";
import { motion } from "motion/react";
import {
  Bus,
  MapPin,
  Route as RouteIcon,
  Users,
  Map as MapIcon,
  CalendarDays,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";
import { Button } from "@/components/ui/button";
import { getSafeInitials } from "@/lib/fare";

const navItems = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Live Fleet Radar", href: "/live-map", icon: MapIcon, badge: "LIVE" },
  { name: "Trips & Dispatch", href: "/trips", icon: CalendarDays },
  { name: "Passenger Bookings", href: "/bookings", icon: CreditCard },
  { name: "Fleet Buses", href: "/buses", icon: Bus },
  { name: "Drivers", href: "/drivers", icon: Users },
  { name: "Transit Routes", href: "/routes", icon: RouteIcon },
  { name: "Stops & Stations", href: "/stops", icon: MapPin },
];

interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (v: boolean) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({
  isOpen,
  setIsOpen,
  isCollapsed,
  onToggleCollapse,
}: SidebarProps) {
  const logout = useAuthStore((state) => state.logout);
  const user = useAuthStore((state) => state.user);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, setIsOpen]);

  // Show labels on mobile drawer even if desktop rail is collapsed
  const showLabels = !isCollapsed || isOpen;

  return (
    <aside
      aria-label="Operations navigation"
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border/60 bg-card/95 backdrop-blur-xl transition-[transform,width] duration-200 ease-out lg:translate-x-0 lg:z-20",
        isCollapsed ? "w-64 lg:w-20" : "w-64",
        isOpen ? "translate-x-0" : "-translate-x-full"
      )}
    >
      {/* Brand Header */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-border/40",
          showLabels ? "justify-between px-4" : "justify-center px-2"
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
            <Bus className="h-4.5 w-4.5" />
          </div>
          {showLabels && (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold tracking-tight text-foreground font-sans">
                  Buzo
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider bg-secondary text-secondary-foreground border border-border whitespace-nowrap">
                  Ops
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                Fleet Dispatch Control
              </p>
            </div>
          )}
        </div>

        {/* Mobile close button */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 lg:hidden shrink-0"
          onClick={() => setIsOpen(false)}
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </Button>

        {/* Desktop collapse toggle */}
        {showLabels && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onToggleCollapse}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Expand toggle when collapsed on desktop */}
      {!showLabels && (
        <div className="hidden lg:flex justify-center pt-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            onClick={onToggleCollapse}
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Navigation Links */}
      <div className="flex flex-1 flex-col overflow-y-auto px-3 py-4 space-y-6">
        <div>
          {showLabels && (
            <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-2">
              Control Center
            </p>
          )}
          <nav className="space-y-1">
            {navItems.map((item) => (
              <NavLink
                key={item.name}
                to={item.href}
                end={item.href === "/"}
                title={!showLabels ? item.name : undefined}
                onClick={() => setIsOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "relative group flex items-center rounded-xl py-2 text-xs font-medium transition-colors duration-150",
                    showLabels ? "justify-between px-3" : "justify-center px-2",
                    isActive
                      ? "text-primary-foreground font-semibold"
                      : "text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.div
                        layoutId="admin-sidebar-pill"
                        transition={{
                          type: "spring",
                          stiffness: 480,
                          damping: 36,
                        }}
                        className="absolute inset-0 rounded-xl bg-primary shadow-xs"
                        aria-hidden="true"
                      />
                    )}
                    <div
                      className={cn(
                        "relative z-10 flex items-center min-w-0",
                        showLabels ? "gap-2.5" : "justify-center"
                      )}
                    >
                      <item.icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          isActive
                            ? "text-primary-foreground"
                            : "text-muted-foreground group-hover:text-foreground"
                        )}
                      />
                      {showLabels && (
                        <span className="truncate">{item.name}</span>
                      )}
                    </div>
                    {showLabels && item.badge && (
                      <span
                        className={cn(
                          "relative z-10 text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded-full tracking-wider whitespace-nowrap shrink-0",
                          isActive
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Engine status teaser */}
        {showLabels && (
          <div className="p-3.5 rounded-xl bg-secondary/50 border border-border/70 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>Telemetry Link</span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Real-time WebSocket telemetry syncing with Passenger portal and
              Driver cockpit.
            </p>
          </div>
        )}
      </div>

      {/* Footer / Account */}
      <div className="border-t border-border/60 p-3 space-y-2.5 bg-secondary/15">
        <div
          className={cn(
            "flex items-center gap-2.5",
            showLabels ? "px-1" : "justify-center"
          )}
        >
          <div className="h-8 w-8 shrink-0 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary">
            {getSafeInitials(user?.name, "A")}
          </div>
          {showLabels && (
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">
                {user?.name || "Admin"}
              </p>
              <p
                className="text-[10px] text-muted-foreground truncate"
                title={user?.email || "admin@buzo.com"}
              >
                {user?.email || "admin@buzo.com"}
              </p>
            </div>
          )}
        </div>
        <Button
          variant="outline"
          size={showLabels ? "sm" : "icon"}
          className={cn(
            "text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive border-border/60 cursor-pointer",
            showLabels ? "w-full justify-center" : "w-full h-9"
          )}
          onClick={logout}
          title={!showLabels ? "Sign Out of Admin" : undefined}
          aria-label="Sign Out of Admin"
        >
          <LogOut className={cn("h-3.5 w-3.5", showLabels && "mr-2")} />
          {showLabels && "Sign Out of Admin"}
        </Button>
      </div>
    </aside>
  );
}
