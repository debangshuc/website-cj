"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type SortDirection,
} from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { formatCount, formatDateTime, formatPaise } from "@/lib/format";
import type { SaleListItem, SalesSort } from "../types";
import { SaleRowActions, saleDetailHref } from "./sale-row-actions";

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest("a, button, input, select, [role='menuitem']"))
  );
}

function customerName(sale: SaleListItem): string {
  return sale.customer_name?.trim() || "Walk-in";
}

function itemsLabel(sale: SaleListItem): string {
  const items = `${formatCount(sale.items_count)} ${sale.items_count === 1 ? "item" : "items"}`;
  const units = `${formatCount(sale.units_count)} ${sale.units_count === 1 ? "unit" : "units"}`;
  return `${items} · ${units}`;
}

function SaleStatusBadge({ status }: { status: SaleListItem["status"] }) {
  return status === "void" ? <Badge tone="terracotta">Voided</Badge> : <Badge>Completed</Badge>;
}

function ProfitValue({ sale }: { sale: SaleListItem }) {
  const profit = sale.gross_profit_paise;

  if (profit === undefined) {
    return <>—</>;
  }

  return (
    <span className={cn(profit < 0 && "font-semibold text-terracotta-600")}>
      {formatPaise(profit)}
    </span>
  );
}

function CardsView({ sales, isOwner }: { sales: SaleListItem[]; isOwner: boolean }) {
  return (
    <ul className="flex min-w-0 flex-col gap-3 p-3 md:hidden" data-testid="sales-card-view">
      {sales.map((sale) => {
        const total = formatPaise(sale.total_paise);
        const accessibleName = `View sale ${sale.sale_code}, ${formatDateTime(sale.sold_at)}, ${
          sale.status === "void" ? "voided, " : ""
        }total ${total}`;

        return (
          <li key={sale.id}>
            <Card className="relative p-4">
              <Link
                aria-label={accessibleName}
                className="flex min-w-0 flex-col gap-2 pr-10"
                href={saleDetailHref(sale)}
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <span className="text-body-strong text-ink tabular-nums">{sale.sale_code}</span>
                  <SaleStatusBadge status={sale.status} />
                </div>

                <p className="text-small text-ink-muted">
                  {formatDateTime(sale.sold_at)} · {sale.payment_method_name}
                </p>

                <p className="text-small">
                  <span className={cn(!sale.customer_name?.trim() && "text-ink-muted")}>
                    {customerName(sale)}
                  </span>
                  <span className="text-ink-muted"> · {itemsLabel(sale)}</span>
                </p>

                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span
                    className={cn(
                      "text-body-strong tabular-nums",
                      sale.status === "void" ? "text-ink-muted" : "text-ink",
                    )}
                  >
                    {total}
                  </span>
                  {isOwner ? (
                    <span className="text-small text-ink-muted">
                      Profit <ProfitValue sale={sale} />
                    </span>
                  ) : null}
                </div>
              </Link>

              <div className="absolute top-2 right-2">
                <SaleRowActions isOwner={isOwner} sale={sale} />
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}

function directionFor(sort: SalesSort, ascending: SalesSort, descending: SalesSort): SortDirection {
  if (sort === ascending) {
    return "ascending";
  }

  if (sort === descending) {
    return "descending";
  }

  return "none";
}

export interface SalesTableProps {
  sales: SaleListItem[];
  isOwner: boolean;
  sort: SalesSort;
  onSort: (column: "sale" | "total" | "profit") => void;
}

/**
 * Owner sees profit; Staff does not (the API omits it). Voided rows stay fully
 * legible, keep a text badge and mute only the total. Rows open the detail
 * route; mobile swaps to stacked cards (08-screens/05-sales.md §5, §9).
 */
export function SalesTable({ sales, isOwner, sort, onSort }: SalesTableProps) {
  const router = useRouter();

  function openRow(event: MouseEvent<HTMLElement>, sale: SaleListItem) {
    if (isInteractiveTarget(event.target)) {
      return;
    }

    router.push(saleDetailHref(sale));
  }

  return (
    <>
      <div className="hidden min-w-0 md:block" data-testid="sales-table-view">
        <Table caption="Sales" containerClassName="rounded-none border-0">
          <TableHeader>
            <TableRow>
              <TableHead
                onSort={() => onSort("sale")}
                sort={directionFor(sort, "sold_at_asc", "sold_at_desc")}
              >
                Sale
              </TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead
                numeric
                onSort={() => onSort("total")}
                sort={sort === "total_desc" ? "descending" : "none"}
              >
                Total
              </TableHead>
              {isOwner ? (
                <TableHead
                  numeric
                  onSort={() => onSort("profit")}
                  sort={sort === "profit_desc" ? "descending" : "none"}
                >
                  Profit
                </TableHead>
              ) : null}
              <TableHead>Status</TableHead>
              <TableHead className="w-16 text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {sales.map((sale) => (
              <TableRow
                className="cursor-pointer"
                key={sale.id}
                onClick={(event) => openRow(event, sale)}
              >
                <TableCell>
                  <div className="flex min-w-0 flex-col">
                    <Link
                      className="text-body-strong text-ink tabular-nums underline-offset-4 hover:underline"
                      href={saleDetailHref(sale)}
                    >
                      {sale.sale_code}
                    </Link>
                    <time
                      className="text-helper whitespace-nowrap text-ink-muted"
                      dateTime={sale.sold_at}
                    >
                      {formatDateTime(sale.sold_at)}
                    </time>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex min-w-0 flex-col">
                    <span
                      className={cn(
                        "text-small",
                        sale.customer_name?.trim() ? "text-ink" : "text-ink-muted",
                      )}
                    >
                      {customerName(sale)}
                    </span>
                    {sale.customer_phone ? (
                      <span className="text-helper text-ink-muted">{sale.customer_phone}</span>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell>
                  <span className="text-small whitespace-nowrap text-ink-muted">
                    {itemsLabel(sale)}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="text-small text-ink">{sale.payment_method_name}</span>
                </TableCell>
                <TableCell className="whitespace-nowrap" numeric>
                  <span
                    className={cn(
                      sale.status === "void"
                        ? "font-normal text-ink-muted"
                        : "font-semibold text-ink",
                    )}
                  >
                    {formatPaise(sale.total_paise)}
                  </span>
                </TableCell>
                {isOwner ? (
                  <TableCell className="whitespace-nowrap" numeric>
                    <ProfitValue sale={sale} />
                  </TableCell>
                ) : null}
                <TableCell>
                  <SaleStatusBadge status={sale.status} />
                </TableCell>
                <TableCell className="text-right">
                  <SaleRowActions isOwner={isOwner} sale={sale} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <CardsView isOwner={isOwner} sales={sales} />
    </>
  );
}
