import { Moon, Sun } from "lucide-react"

import { cn } from "@/lib/utils"
import { useTheme } from "@/hooks/use-theme"

export function ModeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme()

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn(
        "relative inline-flex items-center justify-center h-12 w-12 rounded-xl border border-border/80 bg-card hover:bg-secondary hover:border-primary/40 text-foreground transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.965] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer shrink-0 shadow-2xs touch-manipulation",
        className
      )}
      title={theme === "dark" ? "Switch to light cab mode" : "Switch to dark cab mode"}
      aria-label={theme === "dark" ? "Switch to light cab mode" : "Switch to dark cab mode"}
      aria-pressed={theme === "dark"}
    >
      <Sun className="h-5 w-5 rotate-0 scale-100 opacity-100 transition-[transform,opacity] duration-200 ease-out dark:-rotate-90 dark:scale-95 dark:opacity-0 text-foreground" />
      <Moon className="absolute h-5 w-5 rotate-90 scale-95 opacity-0 transition-[transform,opacity] duration-200 ease-out dark:rotate-0 dark:scale-100 dark:opacity-100 text-foreground" />
      <span className="sr-only">Toggle theme</span>
    </button>
  )
}
