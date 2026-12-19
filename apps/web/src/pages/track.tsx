import { useSearchParams } from "react-router-dom"
import { FleetRadarExplorer } from "@/components/track/fleet-radar-explorer"
import { LiveMapView } from "@/components/track/live-map-view"

export function TrackPage() {
  const [searchParams] = useSearchParams()
  const tripId = searchParams.get("tripId")

  if (!tripId) {
    return <FleetRadarExplorer />
  }

  return <LiveMapView tripId={tripId} />
}
