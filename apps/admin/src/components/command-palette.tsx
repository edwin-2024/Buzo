import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import {
  Search,
  MapPin,
  Bus,
  Navigation,
  Calendar,
  BookOpen,
  Users,
  Radio,
  ExternalLink,
  X,
  LayoutDashboard,
  CornerDownLeft,
  Clock,
} from "lucide-react"

import { routesApi } from "@/api/routes"
import { busesApi } from "@/api/buses"
import { tripsApi } from "@/api/trips"
import { DRIVER_PORTAL_URL, WEB_PORTAL_URL } from "@/lib/env"
import { formatPortalHost } from "@/lib/fare"
import { cn } from "@/lib/utils"

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface PaletteRoute {
  id: string
  name: string
  stops?: { stop?: { name?: string } }[]
}

interface PaletteBus {
  id: string
  number: string
  capacity?: number
  driver?: { user?: { name?: string } } | null
}

interface PaletteTrip {
  id: string
  status?: string
  departureTime?: string
  route?: { name?: string }
  bus?: { number?: string }
}

interface PaletteItem {
  id: string
  section: string
  label: string
  subtitle?: string
  badge: string
  icon: typeof LayoutDashboard
  action: () => void
  external?: boolean
}

const LISTBOX_ID = "command-palette-listbox"

const NAVIGATION_COMMANDS = [
  {
    id: "nav-dashboard",
    label: "Dashboard",
    category: "Operations",
    path: "/",
    icon: LayoutDashboard,
    keywords: "overview revenue kpi home",
  },
  {
    id: "nav-radar",
    label: "Live Fleet Radar",
    category: "Operations",
    path: "/live-map",
    icon: Radio,
    keywords: "gps map socket radar tracking",
  },
  {
    id: "nav-trips",
    label: "Trips & Dispatch",
    category: "Management",
    path: "/trips",
    icon: Calendar,
    keywords: "schedule dispatch departure timetable",
  },
  {
    id: "nav-bookings",
    label: "Passenger Bookings",
    category: "Management",
    path: "/bookings",
    icon: BookOpen,
    keywords: "tickets reservations passengers payments",
  },
  {
    id: "nav-buses",
    label: "Fleet Buses",
    category: "Fleet",
    path: "/buses",
    icon: Bus,
    keywords: "coaches vehicles capacity",
  },
  {
    id: "nav-drivers",
    label: "Drivers",
    category: "Fleet",
    path: "/drivers",
    icon: Users,
    keywords: "crew operators staff",
  },
  {
    id: "nav-routes",
    label: "Transit Routes",
    category: "Network",
    path: "/routes",
    icon: Navigation,
    keywords: "corridors lines paths",
  },
  {
    id: "nav-stops",
    label: "Stops & Stations",
    category: "Network",
    path: "/stops",
    icon: MapPin,
    keywords: "terminals stations coordinates",
  },
]

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate()
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  // Refs avoid re-attaching the global keydown listener whenever `open` flips.
  const openRef = useRef(open)
  const onOpenChangeRef = useRef(onOpenChange)
  useEffect(() => {
    openRef.current = open
    onOpenChangeRef.current = onOpenChange
  }, [open, onOpenChange])

  const { data: routes } = useQuery<PaletteRoute[]>({
    queryKey: ["routes"],
    queryFn: routesApi.getAll,
    enabled: open,
    staleTime: 30_000,
  })

  const { data: buses } = useQuery<PaletteBus[]>({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
    enabled: open,
    staleTime: 30_000,
  })

  const { data: trips } = useQuery<PaletteTrip[]>({
    queryKey: ["trips"],
    queryFn: tripsApi.getAll,
    enabled: open,
    staleTime: 30_000,
  })

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        onOpenChangeRef.current(!openRef.current)
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  useEffect(() => {
    if (open) {
      setActiveIndex(0)
    } else {
      setQuery("")
      setActiveIndex(0)
    }
  }, [open])

  const items = useMemo<PaletteItem[]>(() => {
    const normalized = query.trim().toLowerCase()
    const list: PaletteItem[] = []

    const navigateAndClose = (path: string) => {
      onOpenChange(false)
      navigate(path)
    }

    const openExternalAndClose = (url: string) => {
      onOpenChange(false)
      window.open(url, "_blank", "noopener,noreferrer")
    }

    const matchedCommands = NAVIGATION_COMMANDS.filter((cmd) => {
      if (!normalized) return true
      return (
        cmd.label.toLowerCase().includes(normalized) ||
        cmd.category.toLowerCase().includes(normalized) ||
        cmd.keywords.includes(normalized)
      )
    })

    for (const cmd of matchedCommands) {
      list.push({
        id: cmd.id,
        section: "Control Center",
        label: cmd.label,
        badge: cmd.category,
        icon: cmd.icon,
        action: () => navigateAndClose(cmd.path),
      })
    }

    if (normalized.length > 0) {
      const matchedRoutes = (routes ?? [])
        .filter((r) => {
          const nameMatch = r.name?.toLowerCase().includes(normalized)
          const stopMatch = r.stops?.some((rs) =>
            rs.stop?.name?.toLowerCase().includes(normalized)
          )
          return nameMatch || stopMatch
        })
        .slice(0, 4)

      for (const route of matchedRoutes) {
        list.push({
          id: `route-${route.id}`,
          section: "Routes",
          label: route.name,
          subtitle: `${route.stops?.length || 0} stops`,
          badge: "Route",
          icon: Navigation,
          action: () =>
            navigateAndClose(`/routes?q=${encodeURIComponent(route.name)}`),
        })
      }

      const matchedBuses = (buses ?? [])
        .filter(
          (b) =>
            b.number?.toLowerCase().includes(normalized) ||
            b.driver?.user?.name?.toLowerCase().includes(normalized)
        )
        .slice(0, 4)

      for (const bus of matchedBuses) {
        list.push({
          id: `bus-${bus.id}`,
          section: "Fleet Vehicles",
          label: bus.number,
          subtitle: `${bus.capacity ?? 0} seats${bus.driver?.user?.name ? ` • ${bus.driver.user.name}` : " • Unassigned"}`,
          badge: "Bus",
          icon: Bus,
          action: () =>
            navigateAndClose(`/buses?q=${encodeURIComponent(bus.number)}`),
        })
      }

      const matchedTrips = (trips ?? [])
        .filter(
          (t) =>
            t.route?.name?.toLowerCase().includes(normalized) ||
            t.bus?.number?.toLowerCase().includes(normalized) ||
            t.status?.toLowerCase().includes(normalized) ||
            t.id?.toLowerCase().includes(normalized)
        )
        .slice(0, 4)

      for (const trip of matchedTrips) {
        const depLabel = trip.departureTime
          ? new Date(trip.departureTime).toLocaleDateString("en-IN", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "Scheduled"
        const deepLinkTerm = trip.bus?.number || trip.route?.name || trip.id
        list.push({
          id: `trip-${trip.id}`,
          section: "Scheduled Trips",
          label: `${trip.route?.name || "Transit Line"} • ${trip.bus?.number || "Coach"}`,
          subtitle: depLabel,
          badge: trip.status || "SCHEDULED",
          icon: Clock,
          action: () =>
            navigateAndClose(`/trips?q=${encodeURIComponent(deepLinkTerm)}`),
        })
      }
    }

    const portals = [
      {
        id: "portal-web",
        label: "Open Passenger Web App",
        url: WEB_PORTAL_URL,
        host: formatPortalHost(WEB_PORTAL_URL),
        keywords: "passenger web app customer 5173",
      },
      {
        id: "portal-driver",
        label: "Open Driver Cockpit",
        url: DRIVER_PORTAL_URL,
        host: formatPortalHost(DRIVER_PORTAL_URL),
        keywords: "driver cockpit telemetry hud 5175",
      },
    ].filter(
      (p) =>
        !normalized ||
        p.label.toLowerCase().includes(normalized) ||
        p.host.toLowerCase().includes(normalized) ||
        p.keywords.includes(normalized)
    )

    for (const portal of portals) {
      list.push({
        id: portal.id,
        section: "External Portals",
        label: portal.label,
        badge: portal.host,
        icon: ExternalLink,
        external: true,
        action: () => openExternalAndClose(portal.url),
      })
    }

    return list
  }, [query, routes, buses, trips, navigate, onOpenChange])

  const clampedIndex =
    items.length === 0 ? -1 : Math.min(activeIndex, items.length - 1)

  useEffect(() => {
    if (clampedIndex >= 0) {
      itemRefs.current[clampedIndex]?.scrollIntoView({ block: "nearest" })
    }
  }, [clampedIndex])

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (items.length === 0) return

    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActiveIndex((prev) => (prev + 1) % items.length)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length)
    } else if (e.key === "Enter" && clampedIndex >= 0) {
      e.preventDefault()
      items[clampedIndex]?.action()
    }
  }

  const groupedSections = useMemo(() => {
    const groups: {
      title: string
      entries: { item: PaletteItem; index: number }[]
    }[] = []
    const indexByTitle = new Map<string, number>()

    items.forEach((item, index) => {
      const existingIdx = indexByTitle.get(item.section)
      if (existingIdx !== undefined) {
        groups[existingIdx].entries.push({ item, index })
      } else {
        indexByTitle.set(item.section, groups.length)
        groups.push({ title: item.section, entries: [{ item, index }] })
      }
    })

    return groups
  }, [items])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        {/* Instant open/close — zero enter/exit animation or full-screen blur */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[16%] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            Command Palette
          </DialogPrimitive.Title>

          <div className="flex items-center px-4 py-3 border-b border-border gap-3">
            <Search className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
            <input
              autoFocus
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls={LISTBOX_ID}
              aria-autocomplete="list"
              aria-label="Search commands, routes, buses, or trips"
              placeholder="Jump to page, route, bus number, or trip..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={handleInputKeyDown}
              aria-activedescendant={
                clampedIndex >= 0 && items[clampedIndex]
                  ? `cmd-item-${items[clampedIndex].id}`
                  : undefined
              }
              className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none font-medium"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("")
                  setActiveIndex(0)
                }}
                aria-label="Clear search"
                className="text-muted-foreground hover:text-foreground p-1 rounded-md cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-xs font-mono text-muted-foreground bg-secondary rounded border border-border">
              ESC
            </kbd>
          </div>

          <div
            id={LISTBOX_ID}
            role="listbox"
            aria-label="Command palette results"
            className="max-h-[380px] overflow-y-auto p-2 space-y-2 scrollbar-thin"
          >
            {groupedSections.length > 0 ? (
              groupedSections.map((group) => (
                <div key={group.title} className="space-y-0.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-3 pt-1.5 pb-1">
                    {group.title}
                  </div>
                  {group.entries.map(({ item, index }) => {
                    const Icon = item.icon
                    const isSelected = index === clampedIndex
                    return (
                      <button
                        key={item.id}
                        id={`cmd-item-${item.id}`}
                        ref={(el) => {
                          itemRefs.current[index] = el
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={item.action}
                        className={cn(
                          "w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs font-semibold text-left cursor-pointer btn-tactile",
                          isSelected
                            ? "bg-primary/12 text-primary-ink ring-1 ring-primary/25"
                            : "text-foreground hover:bg-secondary/70"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={cn(
                              "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
                              isSelected
                                ? "bg-primary text-primary-foreground"
                                : "bg-secondary text-muted-foreground"
                            )}
                          >
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate">{item.label}</div>
                            {item.subtitle && (
                              <div className="text-xs font-normal text-muted-foreground truncate tabular-nums">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={cn(
                              "text-xs font-mono px-2 py-0.5 rounded border whitespace-nowrap",
                              item.external
                                ? "text-primary-ink bg-primary/10 border-primary/20"
                                : "text-muted-foreground bg-secondary/60 border-border"
                            )}
                          >
                            {item.badge}
                          </span>
                          {isSelected && (
                            <CornerDownLeft
                              className="w-3.5 h-3.5 text-primary-ink hidden sm:block"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              ))
            ) : (
              <div className="py-10 text-center text-xs text-muted-foreground font-medium">
                No matching commands, routes, buses, or trips for &ldquo;{query}&rdquo;
              </div>
            )}
          </div>

          <div className="px-4 py-2 bg-secondary/40 border-t border-border flex items-center justify-between text-xs text-muted-foreground font-mono">
            <span>Buzo Control</span>
            <span className="tabular-nums">↑↓ navigate • ↵ select • esc close</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
