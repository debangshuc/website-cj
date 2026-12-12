"use client";

import { ReceiptText } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatPaise, formatRelativeTime } from "@/lib/format";
import type { DashboardRecentSale } from "../view";

function statusBadge(status: DashboardRecentSale["status"]) {
  return status === "void" ? (
    <Badge tone="terracotta">Voided</Badge>
  ) : (
    <Badge tone="sage">Completed</Badge>
  );
}

/**
 * Latest five sales, newest first. The aggregate endpoint does not carry a
 * payment method or line units, so those columns wait on an API extension.
 */
export function RecentSalesCard({ sales }: { sales: DashboardRecentSale[] }) {
  return (
    <section aria-labelledby="recent-sales-heading" className="min-w-0">
      <Card className="flex h-full min-w-0 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-h3 text-ink" id="recent-sales-heading">
              Recent sales
            </h2>
            <p className="text-helper text-ink-muted">Latest five, newest first</p>
          </div>
          <Link
            className="text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
            href="/sales"
          >
            View all
          </Link>
        </div>

        {sales.length === 0 ? (
          <EmptyState
            action={
              <Button asChild size="sm">
                <Link href="/sales/new">Record a sale</Link>
              </Button>
            }
            className="py-8"
            icon={ReceiptText}
            title="No sales recorded yet."
          />
        ) : (
          <ul className="flex min-w-0 flex-col divide-y divide-border">
            {sales.slice(0, 5).map((sale) => (
              <li className="min-w-0" key={sale.id}>
                <Link
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto_auto]"
                  href={`/sales/${sale.id}`}
                >
                  <span className="order-1 flex min-w-0 flex-col">
                    <span className="truncate font-semibold text-ink tabular-nums">
                      {sale.saleCode}
                    </span>
                    <time
                      className="text-helper text-ink-muted"
                      dateTime={sale.soldAt}
                      title={formatDateTime(sale.soldAt)}
                    >
                      {formatRelativeTime(sale.soldAt)}
                    </time>
                  </span>
                  <span className="order-3 min-w-0 truncate text-small text-ink-muted sm:order-2 sm:text-ink">
                    <span className="sr-only">Customer: </span>
                    {sale.customerName ?? "Walk-in"}
                  </span>
                  <span className="order-4 text-helper whitespace-nowrap text-ink-muted sm:order-3 sm:text-small">
                    <span className="sr-only">Items: </span>
                    {sale.itemsCount} {sale.itemsCount === 1 ? "item" : "items"}
                  </span>
                  {sale.totalPaise !== null ? (
                    <span className="order-5 justify-self-end text-small font-semibold whitespace-nowrap text-ink tabular-nums sm:order-4">
                      <span className="sr-only">Total: </span>
                      {formatPaise(sale.totalPaise)}
                    </span>
                  ) : null}
                  <span className="order-2 justify-self-end sm:order-5">
                    {statusBadge(sale.status)}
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
