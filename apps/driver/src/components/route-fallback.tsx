export function RouteFallback() {
  return (
    <div
      className="min-h-dvh w-full bg-background px-4 py-6"
      role="status"
      aria-label="Loading cockpit"
    >
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="h-14 rounded-xl border border-border/60 bg-card/70 animate-pulse" />
        <div className="h-64 rounded-xl border border-border/60 bg-card/70 animate-pulse" />
        <div className="grid gap-4 md:grid-cols-3">
          <div className="h-40 rounded-xl border border-border/60 bg-card/70 animate-pulse" />
          <div className="h-40 rounded-xl border border-border/60 bg-card/70 animate-pulse hidden md:block" />
          <div className="h-40 rounded-xl border border-border/60 bg-card/70 animate-pulse hidden md:block" />
        </div>
      </div>
    </div>
  )
}
