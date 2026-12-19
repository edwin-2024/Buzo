import { memo, useEffect, useMemo, useRef, useState } from "react"
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
  useMapEvents,
  type MarkerProps,
} from "react-leaflet"
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import { LocateFixed, MapPin } from "lucide-react"

import { MAP_ATTRIBUTION, MAP_TILE_URLS } from "@/lib/env"
import { DEFAULT_MAP_CENTER } from "@/lib/geo"
import { prefersReducedMotion } from "@/lib/motion"
import { useTheme } from "@/hooks/use-theme"
import { useCockpitStore } from "@/stores/cockpit.store"
import type { ValidRouteStop } from "@/types/driver"

// react-leaflet@5 resolves @types/leaflet@1.9.21 while driver uses 1.9.23
type LeafletMarkerIcon = NonNullable<MarkerProps["icon"]>

const NAV_ARROW_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 19 21 12 17 5 21 12 2" fill="white"/></svg>'

const PAUSE_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="white" aria-hidden="true"><path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/></svg>'

function createStopDivIcon(
  orderLabel: number,
  state: "passed" | "current" | "final" | "upcoming"
): LeafletMarkerIcon {
  const bg =
    state === "passed"
      ? "#059669"
      : state === "current"
        ? "#1d4ed8"
        : state === "final"
          ? "#b91c1c"
          : "#1e293b"
  const ring =
    state === "current"
      ? "box-shadow: 0 0 0 4px rgba(29, 78, 216, 0.35), 0 2px 6px rgba(0,0,0,0.3);"
      : "box-shadow: 0 2px 6px rgba(0,0,0,0.3);"

  return L.divIcon({
    className: "driver-stop-marker",
    html: `<div style="width:26px;height:26px;background:${bg};color:#ffffff;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;border:2px solid #ffffff;${ring}">${orderLabel}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  }) as unknown as LeafletMarkerIcon
}

interface CoachDomRefs {
  pill: HTMLDivElement
  rotator: HTMLDivElement
  badgeState: "drive" | "break" | "delay"
}

function buildCoachPopupNode(label: string, lat: number, lng: number, heading: number): HTMLElement {
  const root = document.createElement("div")
  root.className = "text-xs space-y-0.5"
  const title = document.createElement("div")
  title.className = "font-bold"
  title.textContent = `Coach ${label}`
  const coords = document.createElement("div")
  coords.className = "font-mono tabular-nums opacity-80"
  coords.textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)} • ${Math.round(heading)}°`
  root.appendChild(title)
  root.appendChild(coords)
  return root
}

/**
 * Persistent single-node Leaflet marker whose `.buzo-coach-rotator` transform is
 * mutated directly on every telemetry tick so we never destroy/recreate divIcons.
 */
function CoachMarkerLayer({ coachLabel }: { coachLabel: string }) {
  const map = useMap()
  const markerRef = useRef<L.Marker | null>(null)
  const domRef = useRef<CoachDomRefs | null>(null)
  const coachLabelRef = useRef(coachLabel)

  useEffect(() => {
    coachLabelRef.current = coachLabel
  }, [coachLabel])

  useEffect(() => {
    const applyState = (
      pos: { lat: number; lng: number; heading: number } | null,
      onBreak: boolean,
      hasDelay: boolean
    ) => {
      if (!pos) {
        if (markerRef.current) {
          markerRef.current.remove()
          markerRef.current = null
          domRef.current = null
        }
        return
      }

      const nextBadgeState: "drive" | "break" | "delay" = onBreak
        ? "break"
        : hasDelay
          ? "delay"
          : "drive"
      const bg = onBreak ? "#b45309" : hasDelay ? "#b91c1c" : "#1d4ed8"
      const pillBg = onBreak ? "#78350f" : "#0f172a"
      const labelText = `${coachLabelRef.current}${onBreak ? " · BREAK" : ""}`

      if (!markerRef.current || !domRef.current) {
        const wrapper = document.createElement("div")
        wrapper.style.position = "relative"
        wrapper.style.display = "flex"
        wrapper.style.flexDirection = "column"
        wrapper.style.alignItems = "center"

        const pill = document.createElement("div")
        pill.style.position = "absolute"
        pill.style.top = "-26px"
        pill.style.background = pillBg
        pill.style.color = "#ffffff"
        pill.style.fontSize = "11px"
        pill.style.fontWeight = "700"
        pill.style.padding = "2px 7px"
        pill.style.borderRadius = "6px"
        pill.style.whiteSpace = "nowrap"
        pill.style.border = "1px solid rgba(255,255,255,0.22)"
        pill.style.boxShadow = "0 2px 6px rgba(0,0,0,0.35)"
        pill.textContent = labelText

        const rotator = document.createElement("div")
        rotator.className = "buzo-coach-rotator"
        rotator.style.width = "38px"
        rotator.style.height = "38px"
        rotator.style.borderRadius = "9999px"
        rotator.style.background = bg
        rotator.style.border = "3px solid #ffffff"
        rotator.style.boxShadow = "0 4px 14px rgba(15, 23, 42, 0.45)"
        rotator.style.display = "flex"
        rotator.style.alignItems = "center"
        rotator.style.justifyContent = "center"
        rotator.style.transform = onBreak
          ? "rotate(0deg)"
          : `rotate(${Math.round(pos.heading)}deg)`
        rotator.innerHTML = onBreak ? PAUSE_SVG : NAV_ARROW_SVG

        wrapper.appendChild(pill)
        wrapper.appendChild(rotator)

        const icon = L.divIcon({
          className: "driver-coach-marker",
          html: wrapper,
          iconSize: [38, 38],
          iconAnchor: [19, 19],
        })

        const leafletMap = map as unknown as L.Map
        const marker = L.marker([pos.lat, pos.lng], {
          icon,
          zIndexOffset: 1000,
        }).addTo(leafletMap)
        marker.bindPopup(() => {
          const latest = useCockpitStore.getState().livePosition
          return buildCoachPopupNode(
            coachLabelRef.current,
            latest?.lat ?? pos.lat,
            latest?.lng ?? pos.lng,
            latest?.heading ?? pos.heading
          )
        })

        markerRef.current = marker
        domRef.current = { pill, rotator, badgeState: nextBadgeState }
        return
      }

      markerRef.current.setLatLng([pos.lat, pos.lng])
      const refs = domRef.current
      if (refs.pill.textContent !== labelText) {
        refs.pill.textContent = labelText
      }
      if (refs.badgeState !== nextBadgeState) {
        refs.badgeState = nextBadgeState
        refs.pill.style.background = pillBg
        refs.rotator.style.background = bg
        refs.rotator.innerHTML = onBreak ? PAUSE_SVG : NAV_ARROW_SVG
      }
      refs.rotator.style.transform = onBreak
        ? "rotate(0deg)"
        : `rotate(${Math.round(pos.heading)}deg)`
    }

    const initial = useCockpitStore.getState()
    applyState(initial.livePosition, initial.isOnBreak, Boolean(initial.activeDelay))

    const unsubscribe = useCockpitStore.subscribe((state, prev) => {
      if (
        state.livePosition !== prev.livePosition ||
        state.isOnBreak !== prev.isOnBreak ||
        state.activeDelay !== prev.activeDelay
      ) {
        applyState(state.livePosition, state.isOnBreak, Boolean(state.activeDelay))
      }
    })

    return () => {
      unsubscribe()
      if (markerRef.current) {
        markerRef.current.remove()
        markerRef.current = null
        domRef.current = null
      }
    }
  }, [map, coachLabel])

  return null
}

function StopMarkersLayer({ validStops }: { validStops: ValidRouteStop[] }) {
  const currentStopIndex = useCockpitStore((s) => s.currentStopIndex)

  const stopMarkers = useMemo(
    () =>
      validStops.map((stopItem, idx) => {
        const isPassed = stopItem.sortedIndex < currentStopIndex
        const isCurrent = stopItem.sortedIndex === currentStopIndex
        const isLast = idx === validStops.length - 1
        const state = isPassed
          ? "passed"
          : isCurrent
            ? "current"
            : isLast
              ? "final"
              : "upcoming"

        return {
          stopItem,
          icon: createStopDivIcon(stopItem.order, state),
        }
      }),
    [validStops, currentStopIndex]
  )

  return (
    <>
      {stopMarkers.map(({ stopItem, icon }, idx) => (
        <Marker
          key={`${stopItem.stopId}-${idx}`}
          position={[stopItem.lat, stopItem.lng]}
          icon={icon}
        >
          <Popup>
            <div className="text-xs space-y-0.5">
              <div className="font-bold">
                {stopItem.order}. {stopItem.name}
              </div>
              <div className="font-mono tabular-nums opacity-80">
                {stopItem.lat.toFixed(4)}, {stopItem.lng.toFixed(4)}
              </div>
            </div>
          </Popup>
        </Marker>
      ))}
    </>
  )
}

function MapViewportController({
  points,
  autoFollow,
  tripKey,
  fitRequestCount,
  onUserPanOrZoom,
}: {
  points: [number, number][]
  autoFollow: boolean
  tripKey: string
  fitRequestCount: number
  onUserPanOrZoom: () => void
}) {
  const map = useMap()
  const lastFitKeyRef = useRef<string>("")
  const lastFitTriggerRef = useRef<number>(0)
  const programmaticUntilRef = useRef<number>(0)
  const autoFollowRef = useRef(autoFollow)

  useEffect(() => {
    autoFollowRef.current = autoFollow
  }, [autoFollow])

  useMapEvents({
    dragstart: () => {
      if (autoFollowRef.current) {
        onUserPanOrZoom()
      }
    },
    zoomstart: () => {
      if (autoFollowRef.current && Date.now() > programmaticUntilRef.current) {
        onUserPanOrZoom()
      }
    },
  })

  useEffect(() => {
    const needsInitialFit = lastFitKeyRef.current !== tripKey
    const needsManualFit = fitRequestCount !== lastFitTriggerRef.current

    if ((needsInitialFit || needsManualFit) && points.length > 0) {
      const reduced = prefersReducedMotion()
      programmaticUntilRef.current = Date.now() + 450

      if (points.length > 1) {
        const bounds = L.latLngBounds(points)
        map.fitBounds(bounds, {
          padding: [36, 36],
          maxZoom: 14,
          animate: !reduced,
          duration: reduced ? 0 : 0.25,
        })
      } else if (points[0]) {
        map.setView(points[0], 13, { animate: !reduced })
      }
      lastFitKeyRef.current = tripKey
      lastFitTriggerRef.current = fitRequestCount
    }
  }, [points, tripKey, fitRequestCount, map])

  useEffect(() => {
    if (!autoFollow) return

    const panToPos = (lat: number, lng: number) => {
      const reduced = prefersReducedMotion()
      programmaticUntilRef.current = Date.now() + 350
      map.panTo([lat, lng], {
        animate: !reduced,
        duration: reduced ? 0 : 0.25,
      })
    }

    const initialPos = useCockpitStore.getState().livePosition
    if (initialPos) {
      panToPos(initialPos.lat, initialPos.lng)
    }

    const unsubscribe = useCockpitStore.subscribe((state, prev) => {
      if (state.livePosition && state.livePosition !== prev.livePosition) {
        panToPos(state.livePosition.lat, state.livePosition.lng)
      }
    })

    return unsubscribe
  }, [autoFollow, map])

  return null
}

function CoordinatesPill() {
  const livePosition = useCockpitStore((s) => s.livePosition)
  if (!livePosition) return null

  return (
    <div className="absolute bottom-3 left-3 z-[1000] px-3 py-1.5 rounded-xl bg-slate-950/90 text-slate-100 border border-white/15 text-xs font-mono tabular-nums shadow-md backdrop-blur-sm pointer-events-none">
      {livePosition.lat.toFixed(4)}, {livePosition.lng.toFixed(4)} •{" "}
      {Math.round(livePosition.heading)}°
    </div>
  )
}

interface LiveRouteMapProps {
  tripId: string
  routeName: string
  coachLabel: string
  validStops: ValidRouteStop[]
  routePolylinePoints: [number, number][]
  fitRequestCount: number
  onRequestFit: () => void
}

export const LiveRouteMap = memo(function LiveRouteMap({
  tripId,
  routeName,
  coachLabel,
  validStops,
  routePolylinePoints,
  fitRequestCount,
  onRequestFit,
}: LiveRouteMapProps) {
  const { theme } = useTheme()
  const [autoFollowMap, setAutoFollowMap] = useState(true)
  const hasLivePos = useCockpitStore((s) => s.livePosition !== null)

  const initialCenter = useMemo<[number, number]>(() => {
    const pos = useCockpitStore.getState().livePosition
    if (pos) return [pos.lat, pos.lng]
    return routePolylinePoints[0] ?? DEFAULT_MAP_CENTER
  }, [routePolylinePoints])

  const canRenderMap = routePolylinePoints.length > 0 || hasLivePos

  const handleUserPanOrZoom = useMemo(
    () => () => setAutoFollowMap(false),
    []
  )

  return (
    <div
      className="relative z-0 isolate rounded-2xl overflow-hidden border border-border/80 bg-muted h-[260px] sm:h-[340px] lg:h-[380px]"
      aria-label={`Live route map for ${routeName}`}
    >
      {canRenderMap ? (
        <>
          <MapContainer
            center={initialCenter}
            zoom={13}
            scrollWheelZoom={false}
            style={{ height: "100%", width: "100%" }}
          >
            <TileLayer
              key={theme}
              attribution={MAP_ATTRIBUTION}
              url={MAP_TILE_URLS[theme]}
            />

            <MapViewportController
              points={routePolylinePoints}
              autoFollow={autoFollowMap}
              tripKey={tripId}
              fitRequestCount={fitRequestCount}
              onUserPanOrZoom={handleUserPanOrZoom}
            />

            {routePolylinePoints.length > 1 && (
              <>
                <Polyline
                  positions={routePolylinePoints}
                  color={theme === "dark" ? "#60a5fa" : "#1e3a8a"}
                  weight={8}
                  opacity={theme === "dark" ? 0.2 : 0.22}
                />
                <Polyline
                  positions={routePolylinePoints}
                  color={theme === "dark" ? "#3b82f6" : "#1d4ed8"}
                  weight={4.5}
                  opacity={0.92}
                />
              </>
            )}

            <StopMarkersLayer validStops={validStops} />
            <CoachMarkerLayer coachLabel={coachLabel} />
          </MapContainer>

          {/* Floating Map Controls */}
          <div className="absolute top-3 right-3 z-[1000] flex items-center gap-2">
            <button
              type="button"
              aria-pressed={autoFollowMap}
              onClick={() => setAutoFollowMap((prev) => !prev)}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border shadow-md backdrop-blur-sm flex items-center gap-1.5 transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.965] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer touch-manipulation ${
                autoFollowMap
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card/95 text-foreground border-border hover:bg-secondary"
              }`}
            >
              <LocateFixed className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{autoFollowMap ? "Following" : "Free Pan"}</span>
            </button>
            {routePolylinePoints.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setAutoFollowMap(false)
                  onRequestFit()
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border border-border bg-card/95 text-foreground shadow-md backdrop-blur-sm hover:bg-secondary transition-[transform,background-color] duration-150 ease-out active:scale-[0.965] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer touch-manipulation"
              >
                Fit Route
              </button>
            )}
          </div>

          <CoordinatesPill />
        </>
      ) : (
        <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-2">
          <MapPin className="w-8 h-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-bold text-foreground">
            No Route Coordinates Available
          </p>
          <p className="text-xs text-muted-foreground max-w-xs">
            Switch to Device GPS or add coordinates to route stops to visualize the live map.
          </p>
        </div>
      )}
    </div>
  )
})
