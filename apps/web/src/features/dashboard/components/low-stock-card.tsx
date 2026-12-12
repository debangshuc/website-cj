"use client";

import { ChevronRight, PackageCheck } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { DashboardThumbnail } from "./dashboard-thumbnail";
import type { DashboardLowStock } from "../view";

function stockBadgeText(stock: number, threshold: number): string {
  if (stock <= 0) {
    return "0 units";
  }

  if (threshold > 0) {
    return `${stock} / ${threshold}`;
  }

  return `${stock} units`;
}

export interface LowStockCardProps {
  lowStock: DashboardLowStock;
  outOfStockCount: number;
  lowStockCount: number;
}

/** Low/out alerts with filtered-inventory links (08-screens/02 §7, AC-35). */
export function LowStockCard({ lowStock, outOfStockCount, lowStockCount }: LowStockCardProps) {
  const filter = outOfStockCount > lowStockCount ? "out" : "low";
  const viewAllHref = `/inventory?stock=${filter}`;
  const items = lowStock.items.slice(0, 5);

  return (
    <section aria-labelledby="low-stock-heading" className="min-w-0">
      <Card className="flex h-full min-w-0 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-h3 text-ink" id="low-stock-heading">
              Low stock alerts
            </h2>
            <Badge tone={outOfStockCount > 0 ? "terracotta" : "ochre"}>{lowStock.total}</Badge>
          </div>
          {lowStock.total > 0 ? (
            <Link
              className="text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
              href={viewAllHref}
            >
              View all
            </Link>
          ) : null}
        </div>

        {items.length === 0 ? (
          <EmptyState
            className="py-8"
            description="No products are at or below their threshold."
            icon={PackageCheck}
            quiet
            title="Everything is stocked."
          />
        ) : (
          <ul className="flex min-w-0 flex-col divide-y divide-border">
            {items.map((item) => (
              <li className="min-w-0" key={item.id}>
                <Link
                  className="flex min-w-0 items-center gap-3 px-5 py-3 transition-colors duration-[var(--duration-hover)] hover:bg-sage-50"
                  href={`/inventory/${item.id}`}
                >
                  <DashboardThumbnail className="size-8" name={item.name} src={item.image_url} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-small font-semibold text-ink">{item.name}</span>
                    <span className="truncate text-helper text-ink-muted">{item.sku}</span>
                  </span>
                  <Badge
                    aria-label={
                      item.stock_status === "out"
                        ? "0 units, out of stock"
                        : `${item.stock_quantity} of ${item.low_stock_threshold} units`
                    }
                    className="shrink-0"
                    tone={item.stock_status === "out" ? "terracotta" : "ochre"}
                  >
                    {stockBadgeText(item.stock_quantity, item.low_stock_threshold)}
                  </Badge>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
                </Link>
              </li>
            ))}
          </ul>
        )}

        {lowStock.total > 0 ? (
          <div className="mt-auto border-t border-border px-5 py-3">
            <Link
              className="text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
              href={viewAllHref}
            >
              View all {lowStock.total} {lowStock.total === 1 ? "item" : "items"}
            </Link>
          </div>
        ) : null}
      </Card>
    </section>
  );
}
