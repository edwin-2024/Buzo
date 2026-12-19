export function RouteFallback() {
  return (
    <div
      className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6"
      role="status"
      aria-label="Loading view"
    >
      <div className="space-y-6">
        <div className="space-y-2.5">
          <div className="h-7 w-48 rounded-lg bg-muted animate-pulse" />
          <div className="h-4 w-72 max-w-full rounded-md bg-muted/70 animate-pulse" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="h-32 rounded-xl border border-border/60 bg-card/60 animate-pulse" />
          <div className="h-32 rounded-xl border border-border/60 bg-card/60 animate-pulse" />
          <div className="h-32 rounded-xl border border-border/60 bg-card/60 animate-pulse hidden lg:block" />
        </div>
        <div className="h-64 rounded-xl border border-border/60 bg-card/60 animate-pulse" />
      </div>
    </div>
  )
}
