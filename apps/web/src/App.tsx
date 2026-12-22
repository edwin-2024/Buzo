import { lazy, Suspense } from "react"
import { Navigate, Routes, Route } from "react-router-dom"
import { AppLayout } from "@/components/layout/app-layout"
import { RouteFallback } from "@/components/route-fallback"

const HomePage = lazy(() =>
  import("@/pages/home").then((m) => ({ default: m.HomePage }))
)
const SearchPage = lazy(() =>
  import("@/pages/search").then((m) => ({ default: m.SearchPage }))
)
const BookingPage = lazy(() =>
  import("@/pages/booking").then((m) => ({ default: m.BookingPage }))
)
const MyBookingsPage = lazy(() =>
  import("@/pages/my-bookings").then((m) => ({ default: m.MyBookingsPage }))
)
const TrackPage = lazy(() =>
  import("@/pages/track").then((m) => ({ default: m.TrackPage }))
)
const LoginPage = lazy(() =>
  import("@/pages/login").then((m) => ({ default: m.LoginPage }))
)
const RegisterPage = lazy(() =>
  import("@/pages/register").then((m) => ({ default: m.RegisterPage }))
)
const PaymentPage = lazy(() =>
  import("@/pages/payment").then((m) => ({ default: m.PaymentPage }))
)

function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="booking/:tripId" element={<BookingPage />} />
          <Route path="my-bookings" element={<MyBookingsPage />} />
          <Route path="track" element={<TrackPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="payment" element={<PaymentPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

export default App
