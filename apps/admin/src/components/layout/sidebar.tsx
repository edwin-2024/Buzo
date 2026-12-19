import { useEffect } from "react"
import { NavLink } from "react-router-dom"
import { motion } from "motion/react"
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
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { TAB_SPRING } from "@/lib/motion"
import { useAuthStore } from "@/stores/auth.store"
import { useFleetStore } from "@/stores/fleet.store"
import { Button } from "@/components/ui/button"

const navItems = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Live Fleet Radar", href: "/live-map", icon: MapIcon, isLive: true },
  { name: "Trips & Dispatch", href: "/trips", icon: CalendarDays },
  { name: "Passenger Bookings", href: "/bookings", icon: CreditCard },
  { name: "Fleet Buses", href: "/buses", icon: Bus },
  { name: "Drivers", href: "/drivers", icon: Users },
  { name: "Transit Routes", href: "/routes", icon: RouteIcon },
  { name: "Stops & Stations", href: "/stops", icon: MapPin },
]

interface SidebarProps {
  isOpen: boolean
  setIsOpen: (v: boolean) => void
  isCollapsed: boolean
  onToggleCollapse: () => void
}

export function Sidebar({
  isOpen,
  setIsOpen,
  isCollapsed,
  onToggleCollapse,
}: SidebarProps) {
  const logout = useAuthStore((state) => state.logout)
  const isConnected = useFleetStore((state) => state.isConnected)

  useEffect(() => {
    if (!isOpen) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false)
    }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [isOpen, setIsOpen])

  // Always show labels inside the mobile drawer
  const showLabels = !isCollapsed || isOpen

  return (
    <aside
      aria-label="Operations navigation"
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-card transition-transform duration-200 ease-out lg:translate-x-0 lg:z-20",
        isCollapsed ? "w-64 lg:w-[4.5rem]" : "w-64",
        isOpen ? "translate-x-0" : "-translate-x-full"
      )}
    >
      {/* Brand Header */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-border",
          showLabels ? "justify-between px-4" : "justify-center px-2"
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 shrink-0 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shadow-2xs">
            <Bus className="h-4 w-4" aria-hidden="true" />
          </div>
          {showLabels && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-bold tracking-tight text-foreground truncate">
                Buzo
              </span>
              <span className="px-1.5 py-0.5 rounded text-xs font-mono leading-none bg-secondary text-secondary-foreground border border-border whitespace-nowrap">
                Control
              </span>
            </div>
          )}
        </div>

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
      </div>

      {/* Navigation Links */}
      <div className="flex flex-1 flex-col overflow-y-auto px-2.5 py-3 scrollbar-thin">
        {showLabels && (
          <p className="px-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            Operations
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
                  "relative group flex items-center rounded-lg py-2 text-xs font-medium transition-colors duration-150 btn-tactile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  showLabels ? "justify-between px-2.5" : "justify-center px-2",
                  isActive
                    ? "text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.div
                      layoutId="admin-sidebar-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-lg bg-primary shadow-2xs"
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
                      aria-hidden="true"
                    />
                    {showLabels && (
                      <span className="truncate">{item.name}</span>
                    )}
                  </div>
                  {showLabels && item.isLive && (
                    <span
                      className={cn(
                        "relative z-10 text-xs font-mono font-semibold px-1.5 py-0.5 rounded leading-none whitespace-nowrap shrink-0",
                        isActive
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "bg-success/12 text-success border border-success/25"
                      )}
                    >
                      LIVE
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Compact Control Footer */}
      <div className="border-t border-border p-2.5 space-y-2 bg-secondary/20">
        <div
          className={cn(
            "flex items-center gap-2",
            showLabels ? "justify-between px-1" : "flex-col justify-center"
          )}
        >
          <div
            className="flex items-center gap-2 min-w-0"
            title={
              isConnected
                ? "Live fleet telemetry connected"
                : "Fleet telemetry standby"
            }
          >
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              {isConnected && (
                <span className="absolute inline-flex h-full w-full rounded-full bg-success buzo-pulse-ring" />
              )}
              <span
                className={cn(
                  "relative inline-flex rounded-full h-2.5 w-2.5",
                  isConnected ? "bg-success" : "bg-muted-foreground/50"
                )}
              />
            </span>
            {showLabels && (
              <span className="text-xs font-medium text-muted-foreground truncate">
                {isConnected ? "Socket live" : "Socket standby"}
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onToggleCollapse}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </Button>
        </div>

        <Button
          type="button"
          variant="outline"
          size={showLabels ? "sm" : "icon"}
          className={cn(
            "text-xs font-semibold text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink border-border w-full",
            showLabels ? "justify-center" : "h-9"
          )}
          onClick={logout}
          title={!showLabels ? "Sign out" : undefined}
          aria-label="Sign out"
        >
          <LogOut className={cn("h-3.5 w-3.5", showLabels && "mr-2")} />
          {showLabels && "Sign Out"}
        </Button>
      </div>
    </aside>
  )
}
