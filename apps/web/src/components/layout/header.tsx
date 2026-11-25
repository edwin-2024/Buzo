import { useState, useRef, useEffect } from "react"
import { Link, NavLink, useNavigate } from "react-router-dom"
import { AnimatePresence, motion } from "motion/react"
import {
  ArrowUpRight,
  Bus,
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
import { cn } from "@/lib/utils"

const ADMIN_PORTAL_URL = (import.meta.env.VITE_ADMIN_URL || "http://localhost:5174").replace(/\/$/, "")
const DRIVER_PORTAL_URL = (import.meta.env.VITE_DRIVER_URL || "http://localhost:5175").replace(/\/$/, "")

const NAV_SPRING = { type: "spring" as const, duration: 0.35, bounce: 0.15 }
const EASE_OUT = [0.23, 1, 0.32, 1] as const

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
      "relative px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors duration-150 select-none",
      isActive ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
    )

  const mobileLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex items-center gap-2.5 text-sm font-semibold p-2.5 rounded-xl transition-colors duration-150",
      isActive
        ? "bg-primary text-primary-foreground shadow-xs"
        : "text-foreground hover:bg-secondary/70"
    )

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/85 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
      <div className="container mx-auto flex h-16 items-center justify-between px-4 sm:px-6">
        {/* Brand Monogram & Desktop Nav */}
        <div className="flex items-center gap-8">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="relative w-9 h-9 rounded-xl bg-gradient-to-tr from-primary to-blue-500 flex items-center justify-center text-primary-foreground shadow-sm shadow-primary/25 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-105">
              <Bus className="h-5 w-5" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-background animate-pulse" />
            </div>
            <div className="flex flex-col">
              <span className="font-black text-xl tracking-tight leading-none text-foreground flex items-center gap-1.5">
                BUZO
                <span className="text-[10px] uppercase font-bold tracking-widest px-1.5 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">
                  Luxe
                </span>
              </span>
              <span className="text-[10px] text-muted-foreground font-medium tracking-wide">
                Intercity Express
              </span>
            </div>
          </Link>

          {/* Desktop Nav */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex relative isolate gap-1 items-center bg-secondary/45 p-1 rounded-full border border-border/50"
          >
            <NavLink to="/search" className={desktopLinkClass}>
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="web-nav-pill"
                      transition={NAV_SPRING}
                      className="absolute inset-0 z-0 rounded-full bg-primary shadow-xs shadow-primary/25"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5" />
                    Search Trips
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
                      transition={NAV_SPRING}
                      className="absolute inset-0 z-0 rounded-full bg-primary shadow-xs shadow-primary/25"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <Radio
                      className={cn(
                        "w-3.5 h-3.5",
                        isActive ? "text-emerald-200" : "text-emerald-500"
                      )}
                    />
                    Live Radar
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
                        transition={NAV_SPRING}
                        className="absolute inset-0 z-0 rounded-full bg-primary shadow-xs shadow-primary/25"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      <Ticket className="w-3.5 h-3.5" />
                      My Bookings
                    </span>
                  </>
                )}
              </NavLink>
            )}
          </nav>
        </div>

        {/* Action Controls & User Profile */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {/* Quick Portal Switchers */}
          {user?.role === "ADMIN" && (
            <a
              href={ADMIN_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 hover:border-primary/40 transition-colors duration-150 shadow-2xs"
              title="Open Admin Portal"
            >
              <Shield className="w-3.5 h-3.5" /> Admin Portal
              <ArrowUpRight className="w-3 h-3" />
            </a>
          )}
          {user?.role === "DRIVER" && (
            <a
              href={DRIVER_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 hover:bg-emerald-500/20 hover:border-emerald-500/40 transition-colors duration-150 shadow-2xs"
              title="Open Driver Portal"
            >
              <Truck className="w-3.5 h-3.5" /> Driver App
              <ArrowUpRight className="w-3 h-3" />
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
                className="flex items-center gap-2.5 p-1 pr-2.5 rounded-full bg-secondary/60 hover:bg-secondary border border-border/60 transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] cursor-pointer select-none"
              >
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-primary/30 to-blue-500/30 border border-primary/30 flex items-center justify-center font-black text-xs text-primary shadow-2xs">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <div className="text-left hidden sm:block">
                  <div className="text-xs font-bold text-foreground leading-tight max-w-[120px] truncate">
                    {user.name}
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono leading-none">
                    {user.role}
                  </div>
                </div>
              </button>

              {/* Profile Dropdown */}
              <AnimatePresence>
                {isProfileOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -4 }}
                    transition={{ duration: 0.15, ease: EASE_OUT }}
                    role="menu"
                    className="absolute right-0 mt-2 w-56 origin-top-right rounded-2xl bg-card border border-border/80 shadow-2xl p-2 z-50"
                  >
                    <div className="px-3 py-2 border-b border-border/50">
                      <p className="text-xs font-bold text-foreground truncate">{user.name}</p>
                      <p className="text-[11px] text-muted-foreground font-mono truncate">{user.email}</p>
                    </div>
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false)
                          navigate("/my-bookings")
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-foreground hover:bg-secondary/70 flex items-center gap-2 transition-colors duration-150 cursor-pointer"
                      >
                        <Ticket className="w-3.5 h-3.5 text-primary" /> My Tickets &amp; Passes
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false)
                          navigate("/track")
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium text-foreground hover:bg-secondary/70 flex items-center gap-2 transition-colors duration-150 cursor-pointer"
                      >
                        <Radio className="w-3.5 h-3.5 text-emerald-500" /> Live GPS Radar
                      </button>
                    </div>
                    <div className="pt-1 border-t border-border/50">
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false)
                          logout()
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-destructive hover:bg-destructive/10 flex items-center gap-2 transition-colors duration-150 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Sign out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link to="/login">
                <Button variant="ghost" size="sm" className="font-semibold text-xs rounded-full">
                  Log In
                </Button>
              </Link>
              <Link to="/register">
                <Button size="sm" className="font-bold text-xs rounded-full shadow-sm shadow-primary/25">
                  Sign Up
                </Button>
              </Link>
            </div>
          )}

          {/* Mobile hamburger */}
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden rounded-xl h-9 w-9"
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
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="md:hidden border-b border-border/60 bg-card/95 backdrop-blur-xl px-4 py-4 space-y-2"
          >
            <NavLink
              to="/search"
              className={mobileLinkClass}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <Search className="w-4 h-4" /> Search Trips
            </NavLink>
            <NavLink
              to="/track"
              className={mobileLinkClass}
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <Radio className="w-4 h-4 text-emerald-500" /> Live Radar
            </NavLink>
            {user && (
              <NavLink
                to="/my-bookings"
                className={mobileLinkClass}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <Ticket className="w-4 h-4" /> My Bookings
              </NavLink>
            )}
            {user?.role === "ADMIN" && (
              <a
                href={ADMIN_PORTAL_URL}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-sm font-semibold p-2.5 rounded-xl text-primary bg-primary/10 hover:bg-primary/15 transition-colors duration-150"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <span className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4" /> Admin Portal
                </span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            )}
            {user?.role === "DRIVER" && (
              <a
                href={DRIVER_PORTAL_URL}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-sm font-semibold p-2.5 rounded-xl text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/15 transition-colors duration-150"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <span className="flex items-center gap-2.5">
                  <Truck className="w-4 h-4" /> Driver Portal
                </span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
