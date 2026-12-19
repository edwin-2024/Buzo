import { memo, useState } from "react"
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react"

import { useCockpitStore } from "@/stores/cockpit.store"

const PRESET_DELAYS = [
  { min: 5, label: "+5m Traffic", reason: "Heavy Traffic Congestion" },
  { min: 10, label: "+10m Signal", reason: "Traffic Signal Delays" },
  { min: 15, label: "+15m Road Work", reason: "Road Works & Construction" },
  { min: 30, label: "+30m Detour", reason: "Detour / Adverse Weather" },
] as const

/**
 * Keeps custom delay input state isolated so keystrokes never re-render the map or roster.
 */
function CustomDelayForm({
  onReportDelay,
}: {
  onReportDelay: (minutes: number, reason: string) => void
}) {
  const [minutes, setMinutes] = useState("")
  const [reason, setReason] = useState("")

  const parsedMinutes = Number.parseInt(minutes, 10)
  const isValid = Number.isFinite(parsedMinutes) && parsedMinutes > 0 && parsedMinutes <= 240

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValid) return
    onReportDelay(parsedMinutes, reason || "Custom delay broadcast")
    setMinutes("")
    setReason("")
  }

  return (
    <form onSubmit={handleSubmit} className="pt-3 border-t border-border/70 space-y-2.5">
      <p className="text-xs font-bold text-muted-foreground">Custom Delay Alert</p>
      <div className="grid grid-cols-3 gap-2">
        <input
          type="number"
          min={1}
          max={240}
          inputMode="numeric"
          placeholder="Mins"
          aria-label="Custom delay minutes"
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          className="col-span-1 min-h-[48px] px-3 py-2 rounded-xl bg-background border border-input text-base sm:text-sm font-mono tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary"
        />
        <input
          type="text"
          maxLength={120}
          placeholder="Reason (e.g., Toll queue)"
          aria-label="Custom delay reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="col-span-2 min-h-[48px] px-3 py-2 rounded-xl bg-background border border-input text-base sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary"
        />
      </div>
      <button
        type="submit"
        disabled={!isValid}
        className="hud-tap-target w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer"
      >
        Broadcast Custom Delay
      </button>
    </form>
  )
}

interface DelayBroadcastPanelProps {
  onReportDelay: (minutes: number, reason: string) => void
}

export const DelayBroadcastPanel = memo(function DelayBroadcastPanel({
  onReportDelay,
}: DelayBroadcastPanelProps) {
  const activeDelay = useCockpitStore((s) => s.activeDelay)
  const isSocketConnected = useCockpitStore((s) => s.isSocketConnected)
  const isOnline = useCockpitStore((s) => s.isOnline)

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-secondary/40 border border-border/80 flex flex-col justify-between gap-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-primary-ink shrink-0" aria-hidden="true" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
              Delay Broadcast
            </h3>
          </div>

          {activeDelay ? (
            <button
              type="button"
              onClick={() => onReportDelay(0, "On time")}
              className="hud-tap-target min-h-[44px] px-3 rounded-xl text-xs font-bold hud-phosphor-emerald bg-emerald-500/10 border border-emerald-600/30 dark:border-emerald-400/30 hover:bg-emerald-500/20 flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Clear &amp; On-Time</span>
            </button>
          ) : (
            <span className="text-xs hud-phosphor-emerald font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>On Schedule</span>
            </span>
          )}
        </div>

        {(!isOnline || !isSocketConnected) && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-600/35 dark:border-amber-400/35 hud-phosphor-amber text-xs font-medium">
            Socket offline — delay status saves locally and replays automatically when reconnected.
          </div>
        )}

        {activeDelay && (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive-ink text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                <strong className="tabular-nums">+{activeDelay.minutes}m</strong>:{" "}
                {activeDelay.reason}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onReportDelay(0, "On time")}
              className="hud-tap-target min-h-[44px] px-3 rounded-xl bg-card text-foreground border border-border text-xs font-bold shrink-0 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              Reset
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {PRESET_DELAYS.map((item) => {
            const isCurrent = activeDelay?.minutes === item.min
            return (
              <button
                key={item.min}
                type="button"
                aria-pressed={isCurrent}
                onClick={() => onReportDelay(item.min, item.reason)}
                className={`hud-tap-target py-2.5 px-3 rounded-xl text-xs font-bold border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer ${
                  isCurrent
                    ? "bg-destructive text-destructive-foreground border-destructive shadow-sm"
                    : "bg-card hover:bg-primary hover:text-primary-foreground text-foreground border-border hover:border-primary"
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      <CustomDelayForm onReportDelay={onReportDelay} />
    </div>
  )
})
