import { useState, useRef, useEffect } from "react"
import { Link, NavLink, useNavigate } from "react-router-dom"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import {
  ArrowUpRight,
  Bus,
  LogIn,
  LogOut,
  Menu,
  Radio,
  Search,
  Shield,
  Ticket,
  Truck,
  X,
} from "lucide-react"

import { useAuthStore } from "@/stores/auth.store"
import { Button } from "@/components/ui/button"
import { ModeToggle } from "@/components/layout/mode-toggle"
import { ADMIN_PORTAL_URL, DRIVER_PORTAL_URL } from "@/lib/env"
import { EASE_OUT, TAB_SPRING } from "@/lib/motion"
import { cn } from "@/lib/utils"

export function Header() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsProfileOpen(false)
        setIsMobileMenuOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [])

  const desktopLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "btn-tactile relative px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors duration-150 select-none whitespace-nowrap",
      isActive
        ? "text-primary-foreground"
        : "text-muted-foreground hover:text-foreground"
    )

  const mobileLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "btn-tactile flex items-center gap-2.5 text-sm font-semibold px-3 py-2.5 rounded-xl transition-colors duration-150",
      isActive
        ? "bg-primary text-primary-foreground"
        : "text-foreground hover:bg-secondary"
    )

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-background/95 backdrop-blur-md">
      <div className="container mx-auto flex h-[60px] max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
        {/* Brand & Desktop Nav */}
        <div className="flex items-center gap-6 min-w-0">
          <Link to="/" className="btn-tactile flex items-center gap-2 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Bus className="h-4.5 w-4.5" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-foreground">
              Buzo
            </span>
          </Link>

          <LayoutGroup id="header-nav">
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex relative isolate items-center gap-0.5 rounded-full border border-border bg-secondary/70 p-1"
            >
              <NavLink to="/search" className={desktopLinkClass}>
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="web-nav-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 z-0 rounded-full bg-primary"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Search className="h-3.5 w-3.5" />
                      Search trips
                    </span>
                  </>
                )}
              </NavLink>

              <NavLink to="/track" className={desktopLinkClass}>
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="web-nav-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 z-0 rounded-full bg-primary"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Radio
                        className={cn(
                          "h-3.5 w-3.5",
                          isActive ? "text-primary-foreground" : "text-success"
                        )}
                      />
                      Live radar
                    </span>
                  </>
                )}
              </NavLink>

              {user && (
                <NavLink to="/my-bookings" className={desktopLinkClass}>
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="web-nav-pill"
                          transition={TAB_SPRING}
                          className="absolute inset-0 z-0 rounded-full bg-primary"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5">
                        <Ticket className="h-3.5 w-3.5" />
                        My bookings
                      </span>
                    </>
                  )}
                </NavLink>
              )}
            </nav>
          </LayoutGroup>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {user?.role === "ADMIN" && (
            <a
              href={ADMIN_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="btn-tactile hidden lg:inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-secondary"
            >
              <Shield className="h-3.5 w-3.5" />
              Admin
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
          {user?.role === "DRIVER" && (
            <a
              href={DRIVER_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="btn-tactile hidden lg:inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-success hover:bg-secondary"
            >
              <Truck className="h-3.5 w-3.5" />
              Driver
              <ArrowUpRight className="h-3 w-3" />
            </a>
          )}

          <ModeToggle />

          {user ? (
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setIsProfileOpen((prev) => !prev)}
                aria-expanded={isProfileOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
                className="btn-tactile flex items-center gap-2 rounded-full border border-border bg-card p-1 sm:pr-3 hover:bg-secondary cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary-ink">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <span className="hidden sm:block max-w-[110px] truncate text-xs font-semibold text-foreground">
                  {user.name}
                </span>
              </button>

              <AnimatePresence>
                {isProfileOpen && (
                  <motion.div
                    initial={{ opacity: 0, transform: "scale(0.96) translateY(-4px)" }}
                    animate={{ opacity: 1, transform: "scale(1) translateY(0px)" }}
                    exit={{ opacity: 0, transform: "scale(0.96) translateY(-4px)" }}
                    transition={{ duration: 0.14, ease: EASE_OUT }}
                    role="menu"
                    aria-label="Account options"
                    className="absolute right-0 z-50 mt-2 w-56 origin-top-right rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
                  >
                    <div className="border-b border-border px-2.5 py-2">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {user.name}
                      </p>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {user.email}
                      </p>
                    </div>
                    <div className="py-1 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsProfileOpen(false)
                          navigate("/my-bookings")
                        }}
                        className="btn-tactile flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-secondary cursor-pointer"
                      >
                        <Ticket className="h-3.5 w-3.5 text-primary-ink" />
                        My bookings
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsProfileOpen(false)
                          navigate("/track")
                        }}
                        className="btn-tactile flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-secondary cursor-pointer"
                      >
                        <Radio className="h-3.5 w-3.5 text-success" />
                        Live radar
                      </button>
                    </div>
                    <div className="border-t border-border pt-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsProfileOpen(false)
                          logout()
                        }}
                        className="btn-tactile flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-destructive-ink hover:bg-destructive/10 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Link to="/login" className="hidden sm:inline-flex">
                <Button variant="ghost" size="sm" className="rounded-full text-xs font-semibold">
                  Log in
                </Button>
              </Link>
              <Link to="/register">
                <Button size="sm" className="rounded-full px-3.5 text-xs font-semibold">
                  Sign up
                </Button>
              </Link>
            </div>
          )}

          {/* Mobile Menu Toggle */}
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden h-9 w-9 rounded-lg"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, transform: "translateY(-6px)" }}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={{ opacity: 0, transform: "translateY(-6px)" }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="md:hidden border-t border-border bg-card px-4 py-3 space-y-1.5 shadow-md"
          >
            <NavLink
              to="/search"
              className={mobileLinkClass}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <Search className="h-4 w-4" /> Search trips
            </NavLink>
            <NavLink
              to="/track"
              className={mobileLinkClass}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <Radio className="h-4 w-4 text-success" /> Live radar
            </NavLink>
            {user && (
              <NavLink
                to="/my-bookings"
                className={mobileLinkClass}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <Ticket className="h-4 w-4" /> My bookings
              </NavLink>
            )}
            {!user && (
              <Link
                to="/login"
                className="btn-tactile sm:hidden flex items-center gap-2.5 rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <LogIn className="h-4 w-4 text-primary-ink" /> Log in
              </Link>
            )}
            {user?.role === "ADMIN" && (
              <a
                href={ADMIN_PORTAL_URL}
                target="_blank"
                rel="noreferrer"
                className="btn-tactile flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-primary-ink hover:bg-secondary"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <span className="flex items-center gap-2.5">
                  <Shield className="h-4 w-4" /> Admin portal
                </span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            )}
            {user?.role === "DRIVER" && (
              <a
                href={DRIVER_PORTAL_URL}
                target="_blank"
                rel="noreferrer"
                className="btn-tactile flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-success hover:bg-secondary"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <span className="flex items-center gap-2.5">
                  <Truck className="h-4 w-4" /> Driver portal
                </span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
