import { memo } from "react"
import {
  CloudOff,
  ExternalLink,
  LogOut,
  Navigation,
  Radio,
  ShieldCheck,
  WifiOff,
} from "lucide-react"

import { ADMIN_PORTAL_URL, WEB_PORTAL_URL } from "@/lib/env"
import { useCockpitStore } from "@/stores/cockpit.store"
import { ModeToggle } from "@/components/mode-toggle"

interface CockpitHeaderProps {
  userName?: string
  hasActiveTrip: boolean
  onLogout: () => void
}

export const CockpitHeader = memo(function CockpitHeader({
  userName,
  hasActiveTrip,
  onLogout,
}: CockpitHeaderProps) {
  const isSocketConnected = useCockpitStore((s) => s.isSocketConnected)
  const isOnline = useCockpitStore((s) => s.isOnline)
  const queuedPatchCount = useCockpitStore((s) => s.queuedPatchCount)

  const displayName = userName?.trim() || "Driver"

  const statusMeta = !isOnline
    ? {
        label: "Offline",
        ariaLabel: `Network offline${queuedPatchCount > 0 ? `, ${queuedPatchCount} updates queued` : ""}`,
        className: "bg-destructive/10 border-destructive/30 text-destructive-ink",
        dotClass: "bg-destructive",
        icon: "cloud-off" as const,
      }
    : !hasActiveTrip
      ? {
          label: "Standby",
          ariaLabel: "Telemetry standby — no active trip running",
          className: "bg-secondary border-border text-muted-foreground",
          dotClass: "bg-muted-foreground",
          icon: "standby" as const,
        }
      : isSocketConnected
        ? {
            label: "Telemetry Live",
            ariaLabel: `Telemetry socket connected${queuedPatchCount > 0 ? `, syncing ${queuedPatchCount} updates` : ""}`,
            className: "bg-emerald-500/10 border-emerald-600/30 dark:border-emerald-400/30 hud-phosphor-emerald",
            dotClass: "bg-emerald-600 dark:bg-emerald-400",
            icon: "radio" as const,
          }
        : {
            label: "Reconnecting",
            ariaLabel: `Telemetry socket offline — HTTP fallback active${queuedPatchCount > 0 ? `, ${queuedPatchCount} updates queued` : ""}`,
            className: "bg-amber-500/10 border-amber-600/35 dark:border-amber-400/35 hud-phosphor-amber",
            dotClass: "bg-amber-600 dark:bg-amber-400",
            icon: "wifi-off" as const,
          }

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-card/95 backdrop-blur-md safe-pt shadow-xs">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        {/* Brand */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-xs shrink-0">
            <Navigation className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-base tracking-tight text-foreground">Buzo</span>
              <span className="px-1.5 py-0.5 rounded text-xs font-mono font-semibold uppercase tracking-wide bg-secondary text-secondary-foreground border border-border">
                Cockpit
              </span>
            </div>
            <p className="hidden sm:block text-xs text-muted-foreground font-medium truncate">
              In-Cab Transit Navigation
            </p>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Socket / Network Status Pill */}
          <div
            role="status"
            aria-label={statusMeta.ariaLabel}
            title={statusMeta.ariaLabel}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-full border text-xs font-semibold transition-colors ${statusMeta.className}`}
          >
            {statusMeta.icon === "radio" ? (
              <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : statusMeta.icon === "wifi-off" ? (
              <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : statusMeta.icon === "cloud-off" ? (
              <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dotClass}`}
                aria-hidden="true"
              />
            )}
            <span className="hidden sm:inline whitespace-nowrap">{statusMeta.label}</span>
            {queuedPatchCount > 0 && (
              <span className="font-mono tabular-nums text-xs px-1.5 rounded bg-background/70 border border-border/60 text-foreground">
                {queuedPatchCount}
              </span>
            )}
          </div>

          {/* Portal Jumps (desktop only) */}
          <div className="hidden lg:flex items-center gap-1 border-l border-border/70 pl-2.5">
            <a
              href={WEB_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-muted-foreground hover:text-foreground font-medium flex items-center gap-1 px-2.5 py-2 rounded-lg hover:bg-secondary/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Passenger App <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
            </a>
            <a
              href={ADMIN_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-muted-foreground hover:text-foreground font-medium flex items-center gap-1 px-2.5 py-2 rounded-lg hover:bg-secondary/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Admin Portal <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
            </a>
          </div>

          <ModeToggle />

          {/* Driver Identity */}
          <div className="hidden md:flex items-center gap-2 pl-1 min-w-0">
            <div
              className="h-9 w-9 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary-ink shrink-0"
              aria-hidden="true"
            >
              {displayName[0]?.toUpperCase() || "D"}
            </div>
            <div className="text-left max-w-[140px]">
              <div
                className="text-xs font-bold text-foreground leading-tight flex items-center gap-1 truncate"
                title={displayName}
              >
                <span className="truncate">{displayName}</span>
                <ShieldCheck className="w-3.5 h-3.5 text-primary-ink shrink-0" aria-hidden="true" />
              </div>
              <div className="text-xs text-muted-foreground font-mono leading-tight">
                {hasActiveTrip ? "On Route" : "Standby"}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="h-12 w-12 flex items-center justify-center rounded-xl text-muted-foreground hover:text-destructive-ink hover:bg-destructive/10 transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.965] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer shrink-0 touch-manipulation"
            title="Sign out of Cockpit"
            aria-label="Sign out of Cockpit"
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  )
})
