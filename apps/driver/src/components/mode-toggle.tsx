import { Moon, Sun } from "lucide-react"

import { cn } from "../lib/utils"
import { useTheme } from "../hooks/use-theme"

export function ModeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme()

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn(
        "relative inline-flex items-center justify-center h-10 w-10 rounded-xl border border-border/80 bg-card/80 hover:bg-secondary hover:border-primary/40 text-foreground transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer shrink-0 shadow-2xs",
        className
      )}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={theme === "dark"}
    >
      <Sun className="h-4 w-4 rotate-0 scale-100 opacity-100 transition-[transform,opacity] duration-200 ease-out dark:-rotate-90 dark:scale-95 dark:opacity-0 text-foreground" />
      <Moon className="absolute h-4 w-4 rotate-90 scale-95 opacity-0 transition-[transform,opacity] duration-200 ease-out dark:rotate-0 dark:scale-100 dark:opacity-100 text-foreground" />
      <span className="sr-only">Toggle theme</span>
    </button>
  )
}
