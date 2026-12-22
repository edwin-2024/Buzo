import { create } from "zustand"
import { persist } from "zustand/middleware"
import { queryClient } from "@/lib/query-client"
import { PENDING_STATUSES_STORAGE_KEY } from "@/hooks/use-driver-socket"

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
        try {
          localStorage.removeItem(PENDING_STATUSES_STORAGE_KEY)
        } catch {
          // Ignore storage removal errors
        }
        set({ token: null, user: null })
        queryClient.clear()
      },
    }),
    {
      name: "auth-storage",
    }
  )
)
