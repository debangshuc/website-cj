import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { chartColors } from "@/styles/chart-colors";

export interface ChartLegendItem {
  label: string;
  /** A token reference such as `chartColors.revenue`. */
  color: string;
}

export interface ChartLegendProps {
  items: readonly ChartLegendItem[];
  className?: string;
}

export function ChartLegend({ items, className }: ChartLegendProps) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}>
      {items.map((item) => (
        <li className="flex items-center gap-1.5 text-helper text-ink-muted" key={item.label}>
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export interface ChartTooltipItem {
  name?: ReactNode;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
}

export interface ChartTooltipContentProps {
  active?: boolean;
  label?: ReactNode;
  payload?: readonly ChartTooltipItem[];
}

/** Recharts tooltip body styled as the surface card described in the spec. */
export function ChartTooltipContent({ active, label, payload }: ChartTooltipContentProps) {
  if (!active || !payload?.length) {
    return null;
  }

  return (
    <div className="min-w-36 rounded-md border border-border bg-surface p-3 text-small shadow-dialog">
      {label !== undefined && label !== null ? (
        <p className="mb-1.5 font-semibold text-ink">{label}</p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {payload.map((entry, index) => (
          <li className="flex items-center justify-between gap-4" key={`${entry.dataKey ?? index}`}>
            <span className="flex items-center gap-1.5 text-ink-muted">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: entry.color ?? chartColors.revenue }}
              />
              {entry.name}
            </span>
            <span className="font-semibold text-ink tabular-nums">{entry.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
