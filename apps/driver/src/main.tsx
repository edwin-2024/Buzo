import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { MotionConfig } from "motion/react"

import { queryClient } from "@/lib/query-client"
import { ErrorBoundary } from "@/components/error-boundary"
import App from "./App.tsx"
import "./index.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  </StrictMode>
)
