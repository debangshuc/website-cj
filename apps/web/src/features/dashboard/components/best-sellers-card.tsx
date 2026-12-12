"use client";

import { TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";
import { formatCount, formatPaise } from "@/lib/format";
import { DashboardThumbnail } from "./dashboard-thumbnail";
import type { DashboardBestSeller } from "../view";
import type { BestSellerMetric } from "../types";

function sortSellers(
  sellers: DashboardBestSeller[],
  metric: BestSellerMetric,
): DashboardBestSeller[] {
  return [...sellers].sort((left, right) => {
    const units = right.unitsSold - left.unitsSold;
    const revenue = (right.revenuePaise ?? 0) - (left.revenuePaise ?? 0);
    const primary = metric === "revenue" ? revenue : units;

    if (primary !== 0) {
      return primary;
    }

    if (units !== 0) {
      return units;
    }

    if (revenue !== 0) {
      return revenue;
    }

    return left.name.localeCompare(right.name);
  });
}

export interface BestSellersCardProps {
  sellers: DashboardBestSeller[];
  isOwner: boolean;
  rangeLabel: string;
}

/** Top five sellers for the selected range (08-screens/02 §9, AC-36). */
export function BestSellersCard({ sellers, isOwner, rangeLabel }: BestSellersCardProps) {
  const [metric, setMetric] = useState<BestSellerMetric>("units");
  const effectiveMetric: BestSellerMetric = isOwner ? metric : "units";
  const sorted = sortSellers(sellers, effectiveMetric).slice(0, 5);
  const maxUnits = Math.max(1, ...sorted.map((seller) => seller.unitsSold));

  return (
    <section aria-labelledby="best-sellers-heading" className="min-w-0">
      <Card className="flex h-full min-w-0 flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 p-5 pb-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-h3 text-ink" id="best-sellers-heading">
              Best sellers
            </h2>
            <p className="text-helper text-ink-muted">{rangeLabel}</p>
          </div>

          {isOwner ? (
            <div
              aria-label="Best seller metric"
              className="flex items-center gap-1 rounded-full border border-border bg-surface p-1"
              role="group"
            >
              {(
                [
                  { value: "units", label: "Units" },
                  { value: "revenue", label: "Revenue" },
                ] as const
              ).map((option) => (
                <button
                  aria-pressed={effectiveMetric === option.value}
                  className={cn(
                    "h-8 cursor-pointer rounded-full px-2.5 text-helper font-semibold transition-colors duration-[var(--duration-hover)]",
                    effectiveMetric === option.value
                      ? "bg-sage-600 text-white"
                      : "text-ink-muted hover:bg-sage-50 hover:text-ink",
                  )}
                  key={option.value}
                  onClick={() => setMetric(option.value)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {sorted.length === 0 ? (
          <EmptyState className="py-8" icon={TrendingUp} quiet title="No sales in this period." />
        ) : (
          <ul className="flex min-w-0 flex-col divide-y divide-border">
            {sorted.map((seller, index) => (
              <li className="min-w-0" key={seller.productId}>
                <Link
                  className="flex min-w-0 items-center gap-3 px-5 py-3 transition-colors duration-[var(--duration-hover)] hover:bg-sage-50"
                  href={`/inventory/${seller.productId}`}
                >
                  <span
                    aria-hidden="true"
                    className="w-4 shrink-0 text-helper text-ink-subtle tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <DashboardThumbnail className="size-8" name={seller.name} src={seller.imageUrl} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-small font-semibold text-ink">
                      {seller.name}
                    </span>
                    <span className="truncate text-helper text-ink-muted">{seller.sku}</span>
                    {!isOwner ? (
                      <span
                        aria-hidden="true"
                        className="mt-0.5 block h-1.5 w-full overflow-hidden rounded-full bg-sage-100"
                      >
                        <span
                          className="block h-full rounded-full bg-sage-400"
                          style={{ width: `${(seller.unitsSold / maxUnits) * 100}%` }}
                        />
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-small font-semibold whitespace-nowrap text-ink tabular-nums">
                      {formatCount(seller.unitsSold)} {seller.unitsSold === 1 ? "unit" : "units"}
                    </span>
                    {isOwner ? (
                      <span className="block text-helper whitespace-nowrap text-ink-muted tabular-nums">
                        {formatPaise(seller.revenuePaise ?? 0)}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
