import { useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, Search, X } from "lucide-react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Stop } from "@/lib/routes"
import { cn } from "@/lib/utils"

interface StopPickerProps {
  id?: string
  label: string
  placeholder: string
  value: string | null
  stops: Stop[] | undefined
  onChange: (stopId: string | null) => void
  icon: React.ReactNode
  variant?: "hero" | "compact"
  allowAll?: boolean
  oppositeStopId?: string | null
  oppositeRoleLabel?: string
  directReachableIds?: Set<string>
  getSubtext?: (stopName: string) => string
}

export function StopPicker({
  id,
  label,
  placeholder,
  value,
  stops,
  onChange,
  icon,
  variant = "hero",
  allowAll = false,
  oppositeStopId,
  oppositeRoleLabel,
  directReachableIds,
  getSubtext,
}: StopPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)

  // Only focus search input on fine-pointer (desktop) devices so mobile keyboards don't pop up immediately
  useEffect(() => {
    if (!open) return
    if (typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches) {
      const frame = requestAnimationFrame(() => inputRef.current?.focus())
      return () => cancelAnimationFrame(frame)
    }
  }, [open])

  const selectedStop = useMemo(
    () => (value ? stops?.find((s) => s.id === value) : undefined),
    [stops, value]
  )

  const orderedStops = useMemo(() => {
    if (!stops) return []
    const q = query.trim().toLowerCase()
    const matching = q
      ? stops.filter((s) => s.name.toLowerCase().includes(q))
      : stops

    if (!directReachableIds || directReachableIds.size === 0) {
      return matching
    }

    return [...matching].sort((a, b) => {
      const aDirect = directReachableIds.has(a.id) ? 1 : 0
      const bDirect = directReachableIds.has(b.id) ? 1 : 0
      return bDirect - aDirect
    })
  }, [stops, query, directReachableIds])

  const isHero = variant === "hero"

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setQuery("")
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            "btn-tactile flex w-full items-center justify-between border border-input bg-card text-left hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer group",
            isHero
              ? "h-14 rounded-xl px-3.5 shadow-2xs"
              : "h-12 rounded-xl px-3",
            open && "ring-2 ring-ring border-foreground/25"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {isHero ? (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                {icon}
              </div>
            ) : (
              <span className="shrink-0">{icon}</span>
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-medium text-muted-foreground leading-tight">
                {label}
              </span>
              <span
                className={cn(
                  "text-sm font-semibold truncate leading-tight mt-0.5",
                  selectedStop || allowAll
                    ? "text-foreground"
                    : "text-muted-foreground"
                )}
              >
                {selectedStop ? selectedStop.name : placeholder}
              </span>
            </div>
          </div>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:text-foreground",
              open && "rotate-180"
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className={cn(
          "p-2 rounded-xl border-border bg-popover text-popover-foreground shadow-xl",
          isHero ? "w-[min(calc(100vw-2rem),340px)]" : "w-[min(calc(100vw-2rem),290px)]"
        )}
        align="start"
      >
        <div className="relative mb-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search terminals..."
            aria-label={`Search ${label.toLowerCase()}`}
            className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-8 text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear terminal search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
          {allowAll && (
            <button
              type="button"
              onClick={() => {
                onChange(null)
                setOpen(false)
              }}
              className={cn(
                "flex w-full items-center justify-between px-2.5 py-2 rounded-lg text-sm font-medium transition-colors duration-150 cursor-pointer",
                !value
                  ? "bg-secondary text-foreground font-semibold"
                  : "hover:bg-secondary/60 text-muted-foreground hover:text-foreground"
              )}
            >
              <span>{placeholder}</span>
              {!value && <Check className="h-4 w-4 text-primary-ink shrink-0" />}
            </button>
          )}

          {orderedStops.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No terminals found
            </div>
          ) : (
            orderedStops.map((stop) => {
              const isSelected = stop.id === value
              const isOpposite = stop.id === oppositeStopId
              const isDirect = Boolean(directReachableIds?.has(stop.id))
              const subtext = getSubtext?.(stop.name)

              return (
                <button
                  key={stop.id}
                  type="button"
                  disabled={isOpposite}
                  onClick={() => {
                    onChange(stop.id)
                    setOpen(false)
                    setQuery("")
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors duration-150",
                    isOpposite
                      ? "opacity-45 cursor-not-allowed bg-muted/30"
                      : isSelected
                        ? "bg-secondary text-foreground font-semibold cursor-pointer"
                        : "hover:bg-secondary/60 text-foreground cursor-pointer"
                  )}
                >
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-medium truncate leading-tight">
                        {stop.name}
                      </span>
                      {isDirect && !isOpposite && (
                        <span className="shrink-0 text-xs font-medium px-1.5 py-0.5 rounded bg-primary/10 text-primary-ink">
                          Direct
                        </span>
                      )}
                      {isOpposite && oppositeRoleLabel && (
                        <span className="shrink-0 text-xs font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {oppositeRoleLabel}
                        </span>
                      )}
                    </div>
                    {subtext && (
                      <span className="text-xs text-muted-foreground truncate mt-0.5">
                        {subtext}
                      </span>
                    )}
                  </div>
                  {isSelected && (
                    <Check className="h-4 w-4 text-primary-ink shrink-0" />
                  )}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
