import axios from "axios"
import { toast } from "sonner"
import { useAuthStore } from "../stores/auth.store"
import { API_BASE_URL } from "./env"

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
})

api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().token
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const wasAuthed = useAuthStore.getState().isAuthenticated
      useAuthStore.getState().logout()
      if (wasAuthed) {
        toast.error("Session expired. Please sign in again.", { id: "auth-expired" })
      }
    }
    return Promise.reject(error)
  }
)
