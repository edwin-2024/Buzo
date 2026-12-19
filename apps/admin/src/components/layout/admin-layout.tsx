import { useState } from "react"
import { Outlet, useLocation } from "react-router-dom"
import { LayoutGroup, MotionConfig } from "motion/react"

import { FleetSocketProvider } from "@/components/fleet/fleet-socket-provider"
import { Sidebar } from "./sidebar"
import { Header } from "./header"
import { cn } from "@/lib/utils"

export function AdminLayout() {
  const location = useLocation()
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState(false)

  const isFullBleed = location.pathname === "/live-map"

  return (
    <MotionConfig reducedMotion="user">
      <FleetSocketProvider>
        <LayoutGroup id="admin-shell">
          <div className="min-h-screen bg-background flex">
            {/* Mobile sidebar backdrop */}
            {isSidebarOpen && (
              <div
                className="fixed inset-0 z-40 bg-black/50 lg:hidden"
                onClick={() => setIsSidebarOpen(false)}
                aria-hidden="true"
              />
            )}

            <Sidebar
              isOpen={isSidebarOpen}
              setIsOpen={setIsSidebarOpen}
              isCollapsed={isCollapsed}
              onToggleCollapse={() => setIsCollapsed((prev) => !prev)}
            />

            <div
              className={cn(
                "flex-1 flex flex-col min-h-screen w-full min-w-0",
                isCollapsed ? "lg:pl-[4.5rem]" : "lg:pl-64"
              )}
            >
              <Header setIsSidebarOpen={setIsSidebarOpen} />
              <main
                className={cn(
                  "flex-1",
                  isFullBleed
                    ? "h-[calc(100dvh-3.5rem)] overflow-hidden"
                    : "overflow-y-auto"
                )}
              >
                {isFullBleed ? (
                  <Outlet />
                ) : (
                  <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6 lg:px-8 w-full">
                    <Outlet />
                  </div>
                )}
              </main>
            </div>
          </div>
        </LayoutGroup>
      </FleetSocketProvider>
    </MotionConfig>
  )
}
