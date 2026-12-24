import { Link, Outlet } from "react-router-dom"
import { Bus } from "lucide-react"

import { Header } from "./header"
import { ChatbotWidget } from "@/components/chatbot/widget"
import { ErrorBoundary } from "@/components/error-boundary"

export function AppLayout() {
  return (
    <div className="relative flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex-1">
        <Outlet />
      </main>
      <ErrorBoundary fallback={null}>
        <ChatbotWidget />
      </ErrorBoundary>
      <footer className="border-t border-border bg-card/50 py-7">
        <div className="container mx-auto flex max-w-7xl flex-col items-start justify-between gap-5 px-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-primary/10 text-primary-ink">
              <Bus className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-foreground">
                Buzo
              </p>
              <p className="text-xs text-muted-foreground">
                Reserved coach seating and live GPS tracking.
              </p>
            </div>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-5 text-xs font-medium text-muted-foreground"
          >
            <Link
              to="/search"
              className="transition-colors duration-150 hover:text-foreground"
            >
              Search trips
            </Link>
            <Link
              to="/track"
              className="transition-colors duration-150 hover:text-foreground"
            >
              Live radar
            </Link>
            <Link
              to="/my-bookings"
              className="transition-colors duration-150 hover:text-foreground"
            >
              My bookings
            </Link>
            <span className="hidden text-border sm:inline" aria-hidden="true">
              |
            </span>
            <span className="font-mono tabular-nums text-muted-foreground">
              © {new Date().getFullYear()} Buzo
            </span>
          </nav>
        </div>
      </footer>
    </div>
  )
}
