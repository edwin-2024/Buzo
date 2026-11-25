import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { io } from "socket.io-client";
import {
  MapIcon,
  Bus as BusIcon,
  Coffee,
  AlertTriangle,
  Clock,
  Gauge,
  Navigation,
  Radio,
  Search,
  Maximize2,
  X,
  Compass,
  Users,
} from "lucide-react";

import { api } from "@/lib/axios";
import { busesApi } from "@/api/buses";
import { useAuthStore } from "@/stores/auth.store";
import { API_SOCKET_URL } from "@/lib/fare";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// Fix for default Leaflet icon paths
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

// Dynamic SVG Bus Icon with Status Color
const createBusDivIcon = (
  busNumber: string,
  onBreak: boolean,
  delayMinutes: number,
  heading = 0
) => {
  const bg = onBreak ? "#d97706" : delayMinutes > 0 ? "#ef4444" : "#2563eb";
  const safeBusLabel = String(busNumber)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
  return L.divIcon({
    className: "admin-bus-marker",
    html: `
      <div style="position: relative; width: 42px; height: 42px; display: flex; align-items: center; justify-content: center;">
        <div title="Bus ${safeBusLabel}" style="
          width: 38px;
          height: 38px;
          background: ${bg};
          border: 3px solid #ffffff;
          border-radius: 50%;
          box-shadow: 0 4px 12px rgba(0,0,0,0.35);
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          transform: rotate(${heading}deg);
          transition: transform 0.35s ease;
        ">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 6v6"></path>
            <path d="M15 6v6"></path>
            <path d="M2 12h19.6"></path>
            <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.6-.5-1-1.1-1H3.1c-.6 0-1.1.4-1.1 1 0 .4.1.8.2 1.2l.8 2.8h3"></path>
            <path d="M4 6V5c0-1.1.9-2 2-2h12a2 2 0 0 1 2 2v1"></path>
            <circle cx="7" cy="18" r="2"></circle>
            <circle cx="17" cy="18" r="2"></circle>
          </svg>
        </div>
        ${
          !onBreak
            ? `
          <div class="admin-bus-ping" style="
            position: absolute;
            width: 48px;
            height: 48px;
            border-radius: 50%;
            border: 2px solid ${bg};
            top: -3px;
            left: -3px;
            pointer-events: none;
          "></div>
        `
            : ""
        }
      </div>
    `,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -21],
  });
};

// Map Controller for smooth panning & Fit All bounds
function MapController({
  center,
  fitPoints,
  fitTrigger,
}: {
  center: [number, number] | null;
  fitPoints: [number, number][];
  fitTrigger: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (center && !isNaN(center[0]) && !isNaN(center[1])) {
      map.flyTo(center, Math.max(map.getZoom(), 13), { duration: 0.8 });
    }
  }, [center, map]);

  useEffect(() => {
    if (fitTrigger === 0 || fitPoints.length === 0) return;
    if (fitPoints.length === 1) {
      map.flyTo(fitPoints[0], 13, { duration: 0.8 });
      return;
    }
    const bounds = L.latLngBounds(fitPoints);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14, animate: true });
    }
  }, [fitTrigger, fitPoints, map]);

  return null;
}

export function LiveMapPage() {
  const { token } = useAuthStore();
  const [liveLocations, setLiveLocations] = useState<Record<string, any>>({});
  const [busStatuses, setBusStatuses] = useState<
    Record<
      string,
      { onBreak?: boolean; delayMinutes?: number; delayReason?: string }
    >
  >({});
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [selectedCoords, setSelectedCoords] = useState<[number, number] | null>(
    null
  );
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [rosterSearch, setRosterSearch] = useState("");
  const [fitTrigger, setFitTrigger] = useState(0);

  // Fetch all registered buses
  const { data: buses } = useQuery({
    queryKey: ["buses"],
    queryFn: busesApi.getAll,
  });

  // Fetch initial locations
  const { data: initialLocations } = useQuery({
    queryKey: ["bus-locations"],
    queryFn: async () => {
      const { data } = await api.get("/buses/locations");
      return data;
    },
  });

  useEffect(() => {
    if (initialLocations) {
      const locMap: Record<string, any> = {};
      initialLocations.forEach((loc: any) => {
        locMap[loc.busId] = loc;
      });
      setLiveLocations(locMap);
    }
  }, [initialLocations]);

  // Setup Socket.IO connection
  useEffect(() => {
    const socket = io(API_SOCKET_URL, {
      auth: { token },
    });

    const handleConnect = () => {
      setIsSocketConnected(true);
      socket.emit("fleet:join");
    };
    const handleDisconnect = () => setIsSocketConnected(false);

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleDisconnect);
    if (socket.connected) handleConnect();

    socket.on("bus-location-update", (data: any) => {
      if (!data?.busId || !data?.location) return;
      setLiveLocations((prev) => ({
        ...prev,
        [data.busId]: {
          ...prev[data.busId],
          busId: data.busId,
          latitude: data.location.lat,
          longitude: data.location.lng,
          speed: data.speed,
          heading: data.heading,
          bus: data.bus || prev[data.busId]?.bus,
          lastUpdated: data.lastUpdated || new Date().toISOString(),
        },
      }));
    });

    socket.on(
      "bus:delay",
      (data: { busId: string; delayMinutes: number; reason?: string }) => {
        if (!data?.busId) return;
        setBusStatuses((prev) => ({
          ...prev,
          [data.busId]: {
            ...prev[data.busId],
            delayMinutes: data.delayMinutes,
            delayReason: data.reason,
          },
        }));
      }
    );

    socket.on(
      "bus:break",
      (data: { busId: string; onBreak: boolean; reason?: string }) => {
        if (!data?.busId) return;
        setBusStatuses((prev) => ({
          ...prev,
          [data.busId]: {
            ...prev[data.busId],
            onBreak: data.onBreak,
          },
        }));
      }
    );

    return () => {
      socket.emit("fleet:leave");
      socket.disconnect();
    };
  }, [token]);

  const locationArray = useMemo(
    () => Object.values(liveLocations),
    [liveLocations]
  );

  const validPoints = useMemo<[number, number][]>(() => {
    return locationArray
      .map((loc: any): [number, number] | null => {
        const lat = parseFloat(loc.latitude);
        const lng = parseFloat(loc.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return [lat, lng];
      })
      .filter((pt): pt is [number, number] => pt !== null);
  }, [locationArray]);

  // Center map on Bangalore default or first active bus
  const defaultCenter: [number, number] =
    validPoints.length > 0 ? validPoints[0] : [12.9716, 77.5946];

  // Telemetry metrics
  const activeBusesCount = validPoints.length;
  const movingBusesCount = locationArray.filter(
    (l: any) => (l.speed || 0) > 0 && !busStatuses[l.busId]?.onBreak
  ).length;
  const onBreakCount = Object.values(busStatuses).filter(
    (s) => s.onBreak
  ).length;
  const delayedCount = Object.values(busStatuses).filter(
    (s) => (s.delayMinutes || 0) > 0
  ).length;

  const filteredRosterBuses = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return buses || [];
    return (buses || []).filter(
      (bus: any) =>
        bus.number?.toLowerCase().includes(q) ||
        bus.driver?.user?.name?.toLowerCase().includes(q)
    );
  }, [buses, rosterSearch]);

  const selectedBus = useMemo(
    () => (buses || []).find((b: any) => b.id === selectedBusId) || null,
    [buses, selectedBusId]
  );

  const handleFocusBus = (busId: string, lat?: number, lng?: number) => {
    setSelectedBusId(busId);
    if (
      lat !== undefined &&
      lng !== undefined &&
      Number.isFinite(lat) &&
      Number.isFinite(lng)
    ) {
      setSelectedCoords([lat, lng]);
    }
  };

  const handleClearFocus = () => {
    setSelectedBusId(null);
    setSelectedCoords(null);
  };

  const handleFitAllVehicles = () => {
    handleClearFocus();
    setFitTrigger((prev) => prev + 1);
  };

  return (
    <div className="space-y-6">
      <style>{`
        @keyframes admin-bus-ping {
          0% { transform: scale(0.8); opacity: 0.75; }
          100% { transform: scale(1.4); opacity: 0; }
        }
        .admin-bus-ping {
          animation: admin-bus-ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .admin-bus-ping {
            animation: none;
            opacity: 0.35;
          }
        }
      `}</style>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Live Fleet Radar</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Real-time GPS telemetry, vehicle speeds, and dispatch delay alerts.
          </p>
        </div>

        {/* Quick Fleet Health Stats */}
        <div className="flex items-center gap-2 flex-wrap tabular-nums">
          <Badge
            variant="outline"
            className="bg-primary/10 text-primary border-primary/20 px-3 py-1 text-xs"
          >
            <Radio
              className={cn(
                "w-3.5 h-3.5 mr-1.5",
                isSocketConnected && "animate-pulse"
              )}
            />
            {activeBusesCount} Active{" "}
            {activeBusesCount === 1 ? "Vehicle" : "Vehicles"}
          </Badge>
          <Badge
            variant="outline"
            className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 px-3 py-1 text-xs"
          >
            <Navigation className="w-3.5 h-3.5 mr-1.5" />
            {movingBusesCount} In Transit
          </Badge>
          {onBreakCount > 0 && (
            <Badge
              variant="outline"
              className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 px-3 py-1 text-xs"
            >
              <Coffee className="w-3.5 h-3.5 mr-1.5" />
              {onBreakCount} On Break
            </Badge>
          )}
          {delayedCount > 0 && (
            <Badge
              variant="outline"
              className="bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20 px-3 py-1 text-xs"
            >
              <AlertTriangle className="w-3.5 h-3.5 mr-1.5" />
              {delayedCount} Delayed
            </Badge>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Map View */}
        <Card className="lg:col-span-3 h-[620px] flex flex-col border-border/50 bg-card/50 backdrop-blur-sm shadow-sm overflow-hidden relative rounded-2xl">
          <CardHeader className="absolute top-0 left-0 right-0 z-[1000] bg-background/90 backdrop-blur-md border-b px-4 py-2.5 flex flex-row items-center justify-between gap-3 flex-wrap">
            <CardTitle className="flex items-center gap-2 text-base font-bold">
              <MapIcon className="h-4 w-4 text-primary" />
              Fleet Positioning Grid
            </CardTitle>

            <div className="flex items-center gap-2 flex-wrap">
              {(selectedBusId || selectedCoords) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearFocus}
                  className="h-7 px-2.5 text-xs font-semibold"
                >
                  <X className="w-3.5 h-3.5 mr-1" />
                  Clear Focus
                  {selectedBus ? ` (${selectedBus.number})` : ""}
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={validPoints.length === 0}
                onClick={handleFitAllVehicles}
                className="h-7 px-2.5 text-xs font-semibold"
              >
                <Maximize2 className="w-3.5 h-3.5 mr-1" />
                Fit All Vehicles
              </Button>

              <Badge
                variant="outline"
                className={cn(
                  "text-[11px] font-mono px-2 py-0.5 whitespace-nowrap",
                  isSocketConnected
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                    : "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/25"
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full mr-1.5",
                    isSocketConnected ? "bg-emerald-500" : "bg-red-500"
                  )}
                />
                Socket: {isSocketConnected ? "CONNECTED" : "DISCONNECTED"}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="flex-1 p-0 relative">
            <MapContainer
              center={defaultCenter}
              zoom={12}
              scrollWheelZoom={true}
              style={{ height: "100%", width: "100%" }}
              className="z-0"
            >
              <MapController
                center={selectedCoords}
                fitPoints={validPoints}
                fitTrigger={fitTrigger}
              />

              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              {locationArray.map((loc: any) => {
                if (loc.latitude === undefined || loc.longitude === undefined) {
                  return null;
                }
                const lat = parseFloat(loc.latitude);
                const lng = parseFloat(loc.longitude);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

                const busInfo =
                  buses?.find((b: any) => b.id === loc.busId) || loc.bus;
                const busNumber = busInfo?.number || loc.busId.slice(-4);
                const driverName = busInfo?.driver?.user?.name;
                const capacity = busInfo?.capacity;
                const status = busStatuses[loc.busId] || {};
                const isOnBreak = !!status.onBreak;
                const delayMinutes = status.delayMinutes || 0;
                const speed = Math.round(Number(loc.speed || 0));
                const heading = Math.round(Number(loc.heading || 0));

                return (
                  <Marker
                    key={loc.busId}
                    position={[lat, lng]}
                    icon={createBusDivIcon(
                      busNumber,
                      isOnBreak,
                      delayMinutes,
                      heading
                    )}
                  >
                    <Popup className="rounded-xl">
                      <div className="p-1 space-y-2 min-w-[200px] tabular-nums">
                        <div className="flex items-center justify-between border-b pb-1 gap-2">
                          <strong className="text-sm font-bold text-foreground">
                            Coach {busNumber}
                          </strong>
                          {capacity && (
                            <span className="text-[10px] font-mono text-muted-foreground">
                              {capacity} seats
                            </span>
                          )}
                        </div>

                        <div className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground flex items-center gap-1">
                              <Users className="w-3 h-3 text-primary" /> Driver:
                            </span>
                            <span className="font-semibold truncate max-w-[115px]">
                              {driverName || "Unassigned"}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground flex items-center gap-1">
                              <Gauge className="w-3 h-3 text-primary" /> Speed:
                            </span>
                            <span className="font-semibold">
                              {isOnBreak ? "0 km/h (Break)" : `${speed} km/h`}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground flex items-center gap-1">
                              <Compass className="w-3 h-3 text-primary" />{" "}
                              Heading:
                            </span>
                            <span className="font-mono font-medium">
                              {heading}°
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">GPS:</span>
                            <span className="font-mono text-[11px]">
                              {lat.toFixed(4)}, {lng.toFixed(4)}
                            </span>
                          </div>

                          {delayMinutes > 0 && (
                            <div className="flex items-center justify-between text-red-600 font-semibold">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" /> Delay:
                              </span>
                              <span>+{delayMinutes}m</span>
                            </div>
                          )}

                          {isOnBreak && (
                            <div className="flex items-center justify-between text-amber-600 font-semibold">
                              <span className="flex items-center gap-1">
                                <Coffee className="w-3 h-3" /> Status:
                              </span>
                              <span>Rest Break</span>
                            </div>
                          )}
                        </div>

                        <div className="pt-1 border-t text-[10px] text-muted-foreground">
                          Ping:{" "}
                          {new Date(
                            loc.lastUpdated || loc.updatedAt || Date.now()
                          ).toLocaleTimeString()}
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          </CardContent>
        </Card>

        {/* Fleet Sidebar */}
        <Card className="h-[620px] flex flex-col border-border/50 bg-card shadow-sm rounded-2xl overflow-hidden">
          <CardHeader className="p-4 border-b bg-muted/20 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold flex items-center gap-2 tabular-nums">
                <BusIcon className="w-4 h-4 text-primary" />
                Fleet Roster ({filteredRosterBuses.length}
                {rosterSearch ? `/${buses?.length || 0}` : ""})
              </CardTitle>
              {selectedBusId && (
                <button
                  type="button"
                  onClick={handleClearFocus}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Clear focus
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Search coach or driver..."
                className="pl-8 h-8 text-xs bg-background"
              />
            </div>
          </CardHeader>

          <CardContent className="p-3 flex-1 overflow-y-auto space-y-2 scrollbar-thin tabular-nums">
            {filteredRosterBuses.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                {buses?.length === 0
                  ? "No fleet coaches registered."
                  : "No vehicles match your search."}
              </div>
            ) : (
              filteredRosterBuses.map((bus: any) => {
                const loc = liveLocations[bus.id];
                const status = busStatuses[bus.id] || {};
                const lat = loc ? parseFloat(loc.latitude) : NaN;
                const lng = loc ? parseFloat(loc.longitude) : NaN;
                const hasGps = Number.isFinite(lat) && Number.isFinite(lng);
                const isSelected = selectedBusId === bus.id;
                const isOnBreak = !!status.onBreak;
                const delay = status.delayMinutes || 0;
                const driverName = bus.driver?.user?.name;

                return (
                  <button
                    key={bus.id}
                    type="button"
                    disabled={!hasGps}
                    onClick={() => hasGps && handleFocusBus(bus.id, lat, lng)}
                    className={cn(
                      "w-full text-left p-3 rounded-xl border transition-[border-color,box-shadow,background-color] duration-150 text-xs",
                      hasGps ? "cursor-pointer" : "cursor-default opacity-85",
                      isSelected
                        ? "border-primary ring-1 ring-primary bg-primary/5"
                        : "border-border/60 hover:border-primary/40 bg-card"
                    )}
                  >
                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <span className="font-bold text-foreground text-sm flex items-center gap-1.5 min-w-0">
                        <BusIcon className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="font-mono truncate">{bus.number}</span>
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px] px-1.5 py-0 whitespace-nowrap shrink-0",
                          isOnBreak
                            ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                            : delay > 0
                              ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20"
                              : hasGps
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                                : "bg-muted text-muted-foreground"
                        )}
                      >
                        {isOnBreak
                          ? "BREAK"
                          : delay > 0
                            ? `+${delay}m DELAY`
                            : hasGps
                              ? "LIVE"
                              : "IDLE"}
                      </Badge>
                    </div>

                    <div className="text-[11px] text-muted-foreground space-y-0.5">
                      <div className="flex justify-between gap-2">
                        <span>Capacity:</span>
                        <span className="font-medium text-foreground">
                          {bus.capacity} seats
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>Driver:</span>
                        <span
                          className="font-medium text-foreground truncate max-w-[140px]"
                          title={driverName || "Unassigned"}
                        >
                          {driverName || "Unassigned"}
                        </span>
                      </div>
                      {hasGps && (
                        <>
                          <div className="flex justify-between gap-2">
                            <span>GPS:</span>
                            <span className="font-mono text-foreground">
                              {lat.toFixed(4)}, {lng.toFixed(4)}
                            </span>
                          </div>
                          <div className="flex justify-between text-primary font-medium pt-1 border-t border-border/40 mt-1">
                            <span>
                              {Math.round(Number(loc.speed || 0))} km/h •{" "}
                              {Math.round(Number(loc.heading || 0))}°
                            </span>
                            <span>Locate →</span>
                          </div>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
