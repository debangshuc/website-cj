"use client";

import Link from "next/link";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { formatCount, formatPaise } from "@/lib/format";
import { saleItemsLabel, saleUnits } from "../sale-detail";
import type { SaleDetail, SaleDetailItem } from "../types";

function productHref(item: SaleDetailItem): string {
  return `/inventory/${encodeURIComponent(item.product_id)}`;
}

function money(value: number | undefined): string {
  return typeof value === "number" ? formatPaise(value) : "—";
}

function ProductName({ item }: { item: SaleDetailItem }) {
  return (
    <div className="flex min-w-0 flex-col">
      <Link
        className="text-body-strong text-ink underline-offset-4 hover:underline"
        href={productHref(item)}
      >
        {item.product_name}
      </Link>
      <span className="text-helper text-ink-muted">{item.sku}</span>
    </div>
  );
}

function ProfitValue({ value }: { value: number | undefined }) {
  if (typeof value !== "number") {
    return <>—</>;
  }

  return (
    <span className={cn(value < 0 && "font-semibold text-terracotta-600")}>
      {formatPaise(value)}
    </span>
  );
}

/**
 * Line items (08-screens/07 §4). Snapshots are shown verbatim; the product
 * name links to the live product when it still exists. Staff never receive
 * cost/profit fields, and the columns are also gated on the role so a stray
 * payload cannot leak them.
 */
export function SaleItems({ sale, isOwner }: { sale: SaleDetail; isOwner: boolean }) {
  const units = saleUnits(sale);
  const itemCount = sale.items.length;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 p-5 pb-3">
        <h2 className="text-h2 text-ink">Items</h2>
        <p className="text-small text-ink-muted">{saleItemsLabel(sale)}</p>
      </div>

      <div className="hidden min-w-0 md:block" data-testid="sale-items-table">
        <Table
          caption={`Items sold on ${sale.sale_code}`}
          containerClassName="rounded-none border-0 border-t border-border"
        >
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead numeric>Qty</TableHead>
              <TableHead numeric>Unit price</TableHead>
              <TableHead numeric>Line total</TableHead>
              {isOwner ? <TableHead numeric>Unit cost</TableHead> : null}
              {isOwner ? <TableHead numeric>Line profit</TableHead> : null}
            </TableRow>
          </TableHeader>

          <TableBody>
            {sale.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <ProductName item={item} />
                </TableCell>
                <TableCell className="tabular-nums" numeric>
                  {formatCount(item.quantity)}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums" numeric>
                  {formatPaise(item.unit_price_paise)}
                </TableCell>
                <TableCell
                  className="font-semibold whitespace-nowrap text-ink tabular-nums"
                  numeric
                >
                  {formatPaise(item.line_total_paise)}
                </TableCell>
                {isOwner ? (
                  <TableCell className="whitespace-nowrap tabular-nums" numeric>
                    {money(item.unit_cost_paise)}
                  </TableCell>
                ) : null}
                {isOwner ? (
                  <TableCell className="whitespace-nowrap tabular-nums" numeric>
                    <ProfitValue value={item.line_profit_paise} />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>

          <tfoot className="border-t border-border-strong">
            <TableRow>
              <TableCell className="text-small text-ink-muted" colSpan={isOwner ? 6 : 4}>
                Total: {formatCount(itemCount)} {itemCount === 1 ? "item" : "items"} ·{" "}
                {formatCount(units)} {units === 1 ? "unit" : "units"}
              </TableCell>
            </TableRow>
          </tfoot>
        </Table>
      </div>

      <ul
        className="flex min-w-0 flex-col divide-y divide-border md:hidden"
        data-testid="sale-items-cards"
      >
        {sale.items.map((item) => (
          <li className="flex min-w-0 flex-col gap-2 p-4" key={item.id}>
            <div className="flex min-w-0 items-start justify-between gap-3">
              <ProductName item={item} />
              <span className="shrink-0 text-body-strong text-ink tabular-nums">
                {formatPaise(item.line_total_paise)}
              </span>
            </div>
            <p className="text-small text-ink-muted">
              {formatCount(item.quantity)} × {formatPaise(item.unit_price_paise)}
            </p>
            {isOwner ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-helper text-ink-muted">
                <span>Cost {money(item.line_cost_paise)}</span>
                <span>
                  Profit <ProfitValue value={item.line_profit_paise} />
                </span>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
