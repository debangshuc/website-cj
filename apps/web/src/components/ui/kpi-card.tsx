import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type KpiDeltaTone = "auto" | "positive" | "negative" | "neutral";

export interface KpiCardProps {
  label: string;
  /** Pre-formatted value, for example `₹1,84,250.00` or `1,204`. */
  value: ReactNode;
  /** Percentage change versus the comparison window, or `null` when there is no prior data. */
  delta?: number | null;
  /** Hide the delta slot entirely for point-in-time metrics such as inventory value. */
  showDelta?: boolean;
  /** Overrides the automatic positive/negative tone (for example negative profit). */
  deltaTone?: KpiDeltaTone;
  context?: string;
  icon?: ReactNode;
  /** `count` keeps units and stock metrics free of currency styling assumptions. */
  variant?: "money" | "count";
  className?: string;
}

function formatDelta(delta: number): string {
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
}

export function KpiCard({
  label,
  value,
  delta = null,
  showDelta = true,
  deltaTone = "auto",
  context,
  icon,
  variant = "money",
  className,
}: KpiCardProps) {
  const automaticTone =
    delta === null || delta === 0
      ? "bg-slate-100 text-slate-600"
      : delta > 0
        ? "bg-sage-100 text-sage-700"
        : "bg-terracotta-100 text-terracotta-600";

  const toneByOverride: Record<Exclude<KpiDeltaTone, "auto">, string> = {
    positive: "bg-sage-100 text-sage-700",
    negative: "bg-terracotta-100 text-terracotta-600",
    neutral: "bg-slate-100 text-slate-600",
  };

  const tone = deltaTone === "auto" ? automaticTone : toneByOverride[deltaTone];

  const DeltaIcon =
    delta === null || delta === 0 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface-raised p-5 shadow-neu-sm",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">{label}</p>
        {icon ? (
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-sage-50 text-sage-600"
          >
            {icon}
          </span>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <p
          className={cn(
            "text-metric text-ink tabular-nums",
            variant === "count" && "text-metric-sm",
          )}
        >
          {value}
        </p>

        {!showDelta ? null : delta === null ? (
          <span className="text-small text-ink-muted">—</span>
        ) : (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-helper font-semibold tabular-nums",
              tone,
            )}
          >
            <DeltaIcon aria-hidden="true" className="size-3" />
            {formatDelta(delta)}
          </span>
        )}
      </div>

      {showDelta && delta === null ? (
        <p className="text-small text-ink-muted">No prior data</p>
      ) : context ? (
        <p className="text-small text-ink-muted">{context}</p>
      ) : null}
    </div>
  );
}
