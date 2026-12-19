export function RouteFallback() {
  return (
    <div className="space-y-5 py-2" role="status" aria-label="Loading panel">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="h-24 rounded-lg border border-border/60 bg-card/60 animate-pulse" />
        <div className="h-24 rounded-lg border border-border/60 bg-card/60 animate-pulse" />
        <div className="h-24 rounded-lg border border-border/60 bg-card/60 animate-pulse hidden sm:block" />
        <div className="h-24 rounded-lg border border-border/60 bg-card/60 animate-pulse hidden lg:block" />
      </div>
      <div className="h-80 rounded-lg border border-border/60 bg-card/60 animate-pulse" />
    </div>
  )
}
