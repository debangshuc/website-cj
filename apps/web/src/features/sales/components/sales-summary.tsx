import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCount, formatPaise } from "@/lib/format";
import type { SalesSummary } from "../types";

function Metric({ label, value, loading }: { label: string; value: ReactNode; loading: boolean }) {
  return (
    <div className="flex min-w-36 shrink-0 flex-col gap-1 rounded-md bg-bg-subtle px-3 py-2 lg:min-w-0 lg:rounded-none lg:bg-transparent lg:p-0">
      <dt className="text-caption tracking-[0.06em] text-ink-muted uppercase">{label}</dt>
      <dd className="text-metric-sm text-ink tabular-nums">
        {loading ? <Skeleton className="h-6 w-16" /> : value}
      </dd>
    </div>
  );
}

export interface SalesSummaryStripProps {
  summary: SalesSummary | undefined;
  loading: boolean;
  isOwner: boolean;
  range: string;
}

/**
 * The summary follows the active filters and date range. Voided sales are
 * excluded server-side, so an all-voided result shows zero revenue and profit.
 * Staff never receives revenue or profit fields at all.
 */
export function SalesSummaryStrip({ summary, loading, isOwner, range }: SalesSummaryStripProps) {
  const count = summary?.sales_count;
  const countLabel =
    count === undefined ? null : `${formatCount(count)} sale${count === 1 ? "" : "s"}`;

  return (
    <Card aria-busy={loading || undefined} className="p-4 shadow-neu-sm">
      <p className="mb-3 text-small text-ink-muted">
        {range}
        {countLabel ? <> · {countLabel}</> : null}
      </p>

      <dl className="flex gap-4 overflow-x-auto pb-1 lg:grid lg:grid-cols-4">
        <Metric
          label="Sales"
          loading={loading}
          value={summary ? formatCount(summary.sales_count) : "—"}
        />
        <Metric
          label="Units sold"
          loading={loading}
          value={summary ? formatCount(summary.units_count) : "—"}
        />
        {isOwner ? (
          <>
            <Metric
              label="Revenue"
              loading={loading}
              value={
                summary?.revenue_paise !== undefined ? formatPaise(summary.revenue_paise) : "—"
              }
            />
            <Metric
              label="Gross profit"
              loading={loading}
              value={
                summary?.gross_profit_paise !== undefined
                  ? formatPaise(summary.gross_profit_paise)
                  : "—"
              }
            />
          </>
        ) : null}
      </dl>

      <p className="mt-3 text-helper text-ink-muted">
        Voided sales are excluded from these totals.
      </p>
    </Card>
  );
}
