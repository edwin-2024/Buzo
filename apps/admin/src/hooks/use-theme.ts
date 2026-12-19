import { useEffect, useState } from "react"

export type Theme = "light" | "dark"

const THEME_EVENT = "buzo:theme-change"

function readTheme(): Theme {
  if (typeof window === "undefined") return "light"
  try {
    const saved = localStorage.getItem("theme")
    if (saved === "light" || saved === "dark") return saved
  } catch {
    // ignore storage errors
  }
  return document.documentElement.classList.contains("dark") ? "dark" : "light"
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(readTheme)

  useEffect(() => {
    const handleSync = () => setThemeState(readTheme())
    window.addEventListener(THEME_EVENT, handleSync)
    window.addEventListener("storage", handleSync)
    return () => {
      window.removeEventListener(THEME_EVENT, handleSync)
      window.removeEventListener("storage", handleSync)
    }
  }, [])

  const setTheme = (newTheme: Theme) => {
    document.documentElement.classList.toggle("dark", newTheme === "dark")
    try {
      localStorage.setItem("theme", newTheme)
    } catch {
      // ignore storage errors
    }
    setThemeState(newTheme)
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  const toggleTheme = () => {
    setTheme(readTheme() === "dark" ? "light" : "dark")
  }

  return { theme, setTheme, toggleTheme }
}
