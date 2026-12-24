const RAW_API_URL = import.meta.env.VITE_API_URL?.replace(/\/$/, "")

export const API_BASE_URL = RAW_API_URL ? `${RAW_API_URL}/api` : "/api"

export function getSocketUrl(): string {
  if (RAW_API_URL) return RAW_API_URL
  if (typeof window === "undefined") return "http://localhost:3000"
  const { hostname, origin } = window.location
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://localhost:3000"
  }
  return origin
}

export const ADMIN_PORTAL_URL =
  import.meta.env.VITE_ADMIN_URL || "http://localhost:5174"
export const DRIVER_PORTAL_URL =
  import.meta.env.VITE_DRIVER_URL || "http://localhost:5175"

export function getSafeRedirect(target: string | null): string | null {
  if (!target) return null
  if (
    target.startsWith("/") &&
    !target.startsWith("//") &&
    !target.startsWith("/\\")
  ) {
    return target
  }
  try {
    const parsed = new URL(target)
    const allowedOrigins = new Set([
      new URL(ADMIN_PORTAL_URL).origin,
      new URL(DRIVER_PORTAL_URL).origin,
      window.location.origin,
    ])
    return allowedOrigins.has(parsed.origin) ? parsed.href : null
  } catch {
    return null
  }
}

export const MAP_TILE_URLS = {
  light: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  dark: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
} as const

export const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
