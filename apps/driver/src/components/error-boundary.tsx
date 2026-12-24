import { Component, type ErrorInfo, type ReactNode } from "react"
import { AlertTriangle, RotateCcw } from "lucide-react"

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Driver cockpit error boundary caught an error:", error, info)
  }

  private handleReload = () => {
    window.location.reload()
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    const detail = import.meta.env.DEV ? this.state.error?.message?.trim() : undefined

    return (
      <div
        role="alert"
        className="min-h-dvh w-full bg-background text-foreground flex items-center justify-center safe-pt safe-pb safe-px py-8"
      >
        <div className="w-full max-w-md hud-card rounded-2xl p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 border border-destructive/30 text-destructive-ink">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Cockpit Encountered an Error
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Something went wrong while loading this view. Reload the cockpit to recover your
              session.
            </p>
          </div>

          {detail && (
            <p className="rounded-xl bg-secondary/70 border border-border px-3.5 py-2.5 text-xs font-mono text-muted-foreground break-words">
              {detail}
            </p>
          )}

          <button
            type="button"
            onClick={this.handleReload}
            className="hud-tap-target w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Reload Cockpit</span>
          </button>
        </div>
      </div>
    )
  }
}
