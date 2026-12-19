import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RotateCcw,
  Activity,
  Ban,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

type KnownStatus =
  | "PAID"
  | "PENDING"
  | "REFUNDED"
  | "FAILED"
  | "CANCELLED"
  | "SCHEDULED"
  | "BOARDING"
  | "IN_PROGRESS"
  | "COMPLETED"

interface StatusConfig {
  label: string
  className: string
  icon?: typeof CheckCircle2
}

const STATUS_MAP: Record<KnownStatus, StatusConfig> = {
  PAID: {
    label: "PAID",
    className:
      "bg-success/12 text-success border-success/25",
    icon: CheckCircle2,
  },
  PENDING: {
    label: "PENDING",
    className:
      "bg-warning/12 text-warning border-warning/25",
    icon: Clock,
  },
  REFUNDED: {
    label: "REFUNDED",
    className:
      "bg-primary/12 text-primary-ink border-primary/25",
    icon: RotateCcw,
  },
  FAILED: {
    label: "FAILED",
    className:
      "bg-destructive/12 text-destructive-ink border-destructive/25",
    icon: AlertCircle,
  },
  CANCELLED: {
    label: "CANCELLED",
    className:
      "bg-destructive/12 text-destructive-ink border-destructive/25",
    icon: Ban,
  },
  SCHEDULED: {
    label: "SCHEDULED",
    className:
      "bg-primary/12 text-primary-ink border-primary/25",
    icon: Clock,
  },
  BOARDING: {
    label: "BOARDING",
    className:
      "bg-warning/12 text-warning border-warning/25",
    icon: Clock,
  },
  IN_PROGRESS: {
    label: "IN PROGRESS",
    className:
      "bg-success/12 text-success border-success/25",
    icon: Activity,
  },
  COMPLETED: {
    label: "COMPLETED",
    className:
      "bg-secondary text-muted-foreground border-border",
    icon: CheckCircle2,
  },
}

export interface StatusBadgeProps {
  status: string
  showIcon?: boolean
  className?: string
}

export function StatusBadge({
  status,
  showIcon = false,
  className,
}: StatusBadgeProps) {
  const key = status?.toUpperCase() as KnownStatus
  const config = STATUS_MAP[key]
  const Icon = config?.icon

  return (
    <Badge
      variant="outline"
      className={cn(
        "text-xs font-semibold px-2 py-0.5 inline-flex items-center gap-1 whitespace-nowrap font-mono tracking-tight",
        config?.className ?? "bg-secondary text-muted-foreground border-border",
        className
      )}
    >
      {showIcon && Icon && <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {config?.label ?? status}
    </Badge>
  )
}
