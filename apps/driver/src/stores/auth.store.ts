import { create } from "zustand"
import { persist } from "zustand/middleware"
import { queryClient } from "@/lib/query-client"
import {
  ACTIVE_TRIP_STORAGE_KEY,
  BOARDED_STORAGE_KEY,
  PENDING_STATUSES_STORAGE_KEY,
} from "@/lib/storage-keys"
import { useCockpitStore } from "@/stores/cockpit.store"

interface User {
  id: string
  email: string
  name: string
  role: "PASSENGER" | "DRIVER" | "ADMIN"
}

interface AuthState {
  token: string | null
  user: User | null
  setAuth: (token: string, user: User) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      logout: () => {
        for (const key of [
          PENDING_STATUSES_STORAGE_KEY,
          BOARDED_STORAGE_KEY,
          ACTIVE_TRIP_STORAGE_KEY,
        ]) {
          try {
            localStorage.removeItem(key)
          } catch {
            // Ignore storage removal errors
          }
        }
        useCockpitStore.getState().resetTripTelemetry(null, null)
        set({ token: null, user: null })
        queryClient.clear()
      },
    }),
    {
      name: "auth-storage",
    }
  )
)
