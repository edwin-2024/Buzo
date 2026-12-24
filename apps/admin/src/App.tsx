import { lazy, Suspense } from "react"
import { Routes, Route, Navigate } from "react-router-dom"
import { useAuthStore } from "@/stores/auth.store"
import { AdminLayout } from "@/components/layout/admin-layout"
import { RouteFallback } from "@/components/route-fallback"

const LoginPage = lazy(() =>
  import("@/pages/login").then((m) => ({ default: m.LoginPage }))
)
const DashboardPage = lazy(() =>
  import("@/pages/dashboard").then((m) => ({ default: m.DashboardPage }))
)
const StopsPage = lazy(() =>
  import("@/pages/stops").then((m) => ({ default: m.StopsPage }))
)
const BusesPage = lazy(() =>
  import("@/pages/buses").then((m) => ({ default: m.BusesPage }))
)
const DriversPage = lazy(() =>
  import("@/pages/drivers").then((m) => ({ default: m.DriversPage }))
)
const RoutesPage = lazy(() =>
  import("@/pages/routes").then((m) => ({ default: m.RoutesPage }))
)
const TripsPage = lazy(() =>
  import("@/pages/trips").then((m) => ({ default: m.TripsPage }))
)
const BookingsPage = lazy(() =>
  import("@/pages/bookings").then((m) => ({ default: m.BookingsPage }))
)
const LiveMapPage = lazy(() =>
  import("@/pages/live-map").then((m) => ({ default: m.LiveMapPage }))
)

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const role = useAuthStore((state) => state.user?.role)

  if (!isAuthenticated || role !== "ADMIN") {
    return <Navigate to="/login" replace />
  }

  return <>{children}</>
}

function App() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const role = useAuthStore((state) => state.user?.role)
  const isAdminSession = isAuthenticated && role === "ADMIN"

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route
          path="/login"
          element={isAdminSession ? <Navigate to="/" replace /> : <LoginPage />}
        />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="stops" element={<StopsPage />} />
          <Route path="routes" element={<RoutesPage />} />
          <Route path="buses" element={<BusesPage />} />
          <Route path="drivers" element={<DriversPage />} />
          <Route path="trips" element={<TripsPage />} />
          <Route path="bookings" element={<BookingsPage />} />
          <Route path="live-map" element={<LiveMapPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

export default App
