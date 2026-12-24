import { useEffect } from "react"

/**
 * Keeps the cab screen awake via the Screen Wake Lock API while an active trip runs.
 * Automatically re-acquires the lock when the tab returns to visibility and no-ops
 * cleanly on browsers that do not support Wake Lock.
 */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return

    let sentinel: WakeLockSentinel | null = null
    let inFlight = false
    let cancelled = false

    const requestLock = async () => {
      if (cancelled || inFlight || sentinel || document.visibilityState !== "visible") return
      inFlight = true
      try {
        const nextSentinel = await navigator.wakeLock.request("screen")
        if (cancelled || document.visibilityState !== "visible") {
          void nextSentinel.release().catch(() => {
            // Ignore release failures when cancelled before lock resolved
          })
          return
        }
        sentinel = nextSentinel
        sentinel.addEventListener("release", () => {
          if (sentinel === nextSentinel) {
            sentinel = null
          }
        })
      } catch {
        // Browser denied or device is in battery saver mode — fail silently
      } finally {
        inFlight = false
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && !sentinel && !inFlight) {
        void requestLock()
      }
    }

    void requestLock()
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      if (sentinel) {
        void sentinel.release().catch(() => {
          // Ignore release failures during teardown
        })
        sentinel = null
      }
    }
  }, [enabled])
}
