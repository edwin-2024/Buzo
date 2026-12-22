import { Component, type ErrorInfo, type ReactNode } from "react"
import { AlertTriangle, RotateCw } from "lucide-react"

import { Button } from "@/components/ui/button"

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Unhandled application error:", error, errorInfo)
  }

  private handleReload = () => {
    window.location.reload()
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div
        role="alert"
        className="min-h-screen w-full bg-background text-foreground flex items-center justify-center p-6"
      >
        <div className="card-linear rounded-xl p-8 max-w-md w-full text-center flex flex-col items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-destructive/25 bg-destructive/10 text-destructive-ink">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-foreground">
              Something went wrong
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              An unexpected error prevented this view from loading. Reload the
              page to recover.
            </p>
            {import.meta.env.DEV && this.state.error?.message && (
              <p className="mt-2 rounded-md border border-border bg-muted/60 px-3 py-2 font-mono text-xs text-destructive-ink break-words text-left">
                {this.state.error.message}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={this.handleReload}
            className="btn-tactile"
          >
            <RotateCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Reload
          </Button>
        </div>
      </div>
    )
  }
}
