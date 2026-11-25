import { Link, Outlet } from "react-router-dom"
import { MotionConfig } from "motion/react"
import { Bus } from "lucide-react"

import { Header } from "./header"
import { ChatbotWidget } from "@/components/chatbot/widget"

export function AppLayout() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-screen flex-col bg-background">
        <Header />
        <main className="flex-1">
          <Outlet />
        </main>
        <ChatbotWidget />
        <footer className="border-t border-border/60 bg-card/40 py-8">
          <div className="container mx-auto flex flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
                <Bus className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-bold tracking-tight text-foreground">
                  BUZO <span className="font-medium text-muted-foreground">Intercity Express</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  Reserved coach seating &amp; live GPS telemetry.
                </p>
              </div>
            </div>

            <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-5 text-xs font-semibold text-muted-foreground">
              <Link to="/search" className="hover:text-foreground transition-colors duration-150">
                Search Trips
              </Link>
              <Link to="/track" className="hover:text-foreground transition-colors duration-150">
                Live Radar
              </Link>
              <Link to="/my-bookings" className="hover:text-foreground transition-colors duration-150">
                My Bookings
              </Link>
              <span className="text-border hidden sm:inline">|</span>
              <span className="font-normal text-muted-foreground/80 tabular-nums">
                © {new Date().getFullYear()} Buzo Transit
              </span>
            </nav>
          </div>
        </footer>
      </div>
    </MotionConfig>
  )
}
