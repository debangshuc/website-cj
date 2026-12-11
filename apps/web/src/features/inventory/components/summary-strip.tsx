import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { formatCount, formatPaise } from "@/lib/format";
import type { InventorySummary } from "../types";

function Metric({
  label,
  value,
  loading,
  className,
}: {
  label: string;
  value: ReactNode;
  loading: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <dt className="text-caption tracking-[0.06em] text-ink-muted uppercase">{label}</dt>
      <dd className="text-metric-sm text-ink tabular-nums">
        {loading ? <Skeleton className="h-6 w-14" /> : value}
      </dd>
    </div>
  );
}

export interface SummaryStripProps {
  summary: InventorySummary | undefined;
  loading: boolean;
  isOwner: boolean;
  /**
   * Filtered row count. Pass only while filters are active; the secondary
   * "Showing …" line is otherwise replaced with the global-count explanation.
   */
  filteredTotal?: number;
  archivedView?: boolean;
  includeArchived?: boolean;
}

/**
 * Counts always describe all active products so filtering never hides the
 * global picture (08-screens/03-inventory.md §3).
 */
export function SummaryStrip({
  summary,
  loading,
  isOwner,
  filteredTotal,
  archivedView = false,
  includeArchived = false,
}: SummaryStripProps) {
  const showFilteredLine = filteredTotal !== undefined && summary !== undefined;

  return (
    <Card aria-busy={loading || undefined} className="p-4 shadow-neu-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
        <Metric
          label="All products"
          loading={loading}
          value={summary ? formatCount(summary.total_products) : "—"}
        />
        <Metric
          label="Low stock"
          loading={loading}
          value={
            summary ? (
              <Link
                aria-label={`View ${summary.low_stock} low stock product${summary.low_stock === 1 ? "" : "s"}`}
                className="underline-offset-4 hover:underline"
                href="/inventory?stock=low"
              >
                {formatCount(summary.low_stock)}
              </Link>
            ) : (
              "—"
            )
          }
        />
        <Metric
          label="Out of stock"
          loading={loading}
          value={
            summary ? (
              <Link
                aria-label={`View ${summary.out_of_stock} out of stock product${summary.out_of_stock === 1 ? "" : "s"}`}
                className="underline-offset-4 hover:underline"
                href="/inventory?stock=out"
              >
                {formatCount(summary.out_of_stock)}
              </Link>
            ) : (
              "—"
            )
          }
        />
        {isOwner ? (
          <Metric
            label="Inventory value"
            loading={loading}
            value={
              summary?.inventory_value_paise !== undefined
                ? formatPaise(summary.inventory_value_paise)
                : "—"
            }
          />
        ) : null}
      </dl>

      <p className="mt-3 text-helper text-ink-muted">
        {showFilteredLine ? (
          archivedView ? (
            <>
              Showing {formatCount(filteredTotal ?? 0)} archived product
              {filteredTotal === 1 ? "" : "s"}
            </>
          ) : includeArchived ? (
            <>Showing {formatCount(filteredTotal ?? 0)} products including archived</>
          ) : (
            <>
              Showing {formatCount(filteredTotal ?? 0)} of{" "}
              {formatCount(summary?.total_products ?? 0)} products
            </>
          )
        ) : (
          "Counts cover all active products."
        )}
      </p>
    </Card>
  );
}
