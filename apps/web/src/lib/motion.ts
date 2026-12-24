export const EASE_OUT = [0.23, 1, 0.32, 1] as const
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const

export const UI_SPRING = {
  type: "spring" as const,
  duration: 0.24,
  bounce: 0.08,
}

export const TAB_SPRING = {
  type: "spring" as const,
  duration: 0.22,
  bounce: 0,
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}
