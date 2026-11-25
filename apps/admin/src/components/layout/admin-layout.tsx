import { useState } from "react";
import { Outlet } from "react-router-dom";
import { MotionConfig } from "motion/react";

import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { cn } from "@/lib/utils";

export function AdminLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background flex">
        {/* Mobile sidebar backdrop */}
        {isSidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-background/80 backdrop-blur-xs lg:hidden"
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
            "flex-1 flex flex-col min-h-screen w-full min-w-0 transition-[padding] duration-200 ease-out",
            isCollapsed ? "lg:pl-20" : "lg:pl-64"
          )}
        >
          <Header setIsSidebarOpen={setIsSidebarOpen} />
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 w-full">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
