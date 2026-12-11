"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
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
import type { UserRole } from "@/features/auth/types";
import { cn } from "@/lib/cn";
import { formatDateTime, formatPaise, formatRelativeTime } from "@/lib/format";
import type { Product, ProductSort } from "../types";
import { stockQuantityLabel } from "../stock";
import { ProductRowActions } from "./product-row-actions";
import { ProductThumbnail } from "./product-thumbnail";
import { StockBadge } from "./stock-badge";

export type SortColumn = "name" | "stock" | "price" | "updated";

function directionFor(
  sort: ProductSort,
  ascending: ProductSort,
  descending: ProductSort,
): SortDirection {
  if (sort === ascending) {
    return "ascending";
  }

  if (sort === descending) {
    return "descending";
  }

  return "none";
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest("a, button, input, select, [role='menuitem']"))
  );
}

function detailHref(product: Product): string {
  return `/inventory/${encodeURIComponent(product.id)}`;
}

function StockCell({ product }: { product: Product }) {
  return (
    <div className="flex items-center justify-end gap-2">
      <span
        className={cn(
          "tabular-nums",
          product.stock_quantity < 0 && "font-semibold text-terracotta-600",
        )}
      >
        {stockQuantityLabel(product)}
      </span>
      <StockBadge product={product} />
    </div>
  );
}

function UpdatedCell({ product }: { product: Product }) {
  return (
    <time
      className="text-small whitespace-nowrap text-ink-muted"
      dateTime={product.updated_at}
      title={formatDateTime(product.updated_at)}
    >
      {formatRelativeTime(product.updated_at)}
    </time>
  );
}

export interface InventoryTableProps {
  products: Product[];
  role: UserRole;
  isOwner: boolean;
  sort: ProductSort;
  onSort: (column: SortColumn) => void;
}

export function InventoryTable({ products, role, isOwner, sort, onSort }: InventoryTableProps) {
  const router = useRouter();

  function openRow(event: MouseEvent<HTMLElement>, product: Product) {
    if (isInteractiveTarget(event.target)) {
      return;
    }

    router.push(detailHref(product));
  }

  return (
    <>
      <div className="hidden min-w-0 md:block" data-testid="inventory-table-view">
        <Table caption="Products" containerClassName="rounded-none border-0">
          <TableHeader>
            <TableRow>
              <TableHead
                onSort={() => onSort("name")}
                sort={directionFor(sort, "name_asc", "name_desc")}
              >
                Product
              </TableHead>
              <TableHead className="w-36">Category</TableHead>
              {isOwner ? <TableHead numeric>Cost</TableHead> : null}
              <TableHead
                numeric
                onSort={() => onSort("price")}
                sort={directionFor(sort, "price_asc", "price_desc")}
              >
                Selling
              </TableHead>
              <TableHead
                numeric
                onSort={() => onSort("stock")}
                sort={directionFor(sort, "stock_asc", "stock_desc")}
              >
                Stock
              </TableHead>
              <TableHead className="w-32">Status</TableHead>
              <TableHead
                onSort={() => onSort("updated")}
                sort={sort === "updated_desc" ? "descending" : "none"}
              >
                Updated
              </TableHead>
              <TableHead className="w-16 text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((product) => (
              <TableRow
                className="cursor-pointer"
                key={product.id}
                onClick={(event) => openRow(event, product)}
              >
                <TableCell>
                  <div className="flex min-w-0 items-center gap-3">
                    <ProductThumbnail name={product.name} src={product.image_url} />
                    <div className="flex min-w-0 flex-col">
                      <Link
                        className="line-clamp-1 text-body-strong break-words text-ink underline-offset-4 hover:underline"
                        href={detailHref(product)}
                        title={product.name}
                      >
                        {product.name}
                      </Link>
                      <span className="text-small whitespace-nowrap text-ink-muted">
                        {product.sku}
                      </span>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="line-clamp-1 text-small text-ink-muted">
                    {product.category?.name ?? "—"}
                  </span>
                </TableCell>
                {isOwner ? (
                  <TableCell numeric>
                    {product.purchase_price_paise !== undefined
                      ? formatPaise(product.purchase_price_paise)
                      : "—"}
                  </TableCell>
                ) : null}
                <TableCell numeric>
                  {product.selling_price_paise !== undefined
                    ? formatPaise(product.selling_price_paise)
                    : "—"}
                </TableCell>
                <TableCell numeric>
                  <StockCell product={product} />
                </TableCell>
                <TableCell>
                  <StockBadge product={product} />
                </TableCell>
                <TableCell>
                  <UpdatedCell product={product} />
                </TableCell>
                <TableCell className="text-right">
                  <ProductRowActions product={product} role={role} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="flex min-w-0 flex-col gap-3 p-3 md:hidden" data-testid="inventory-card-view">
        {products.map((product) => (
          <li key={product.id}>
            <Card className="p-4" onClick={(event) => openRow(event, product)}>
              <div className="flex min-w-0 items-start gap-3">
                <ProductThumbnail name={product.name} src={product.image_url} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <Link
                      className="line-clamp-1 text-body-strong break-words text-ink underline-offset-4 hover:underline"
                      href={detailHref(product)}
                      title={product.name}
                    >
                      {product.name}
                    </Link>
                    <StockBadge product={product} />
                  </div>

                  <p className="line-clamp-1 text-small text-ink-muted">
                    {product.sku}
                    {" · "}
                    {product.category?.name ?? "—"}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-small">
                      <span className="text-body-strong text-ink tabular-nums">
                        {formatPaise(product.selling_price_paise)}
                      </span>
                      {isOwner && product.purchase_price_paise !== undefined ? (
                        <span className="text-ink-muted">
                          Cost {formatPaise(product.purchase_price_paise)}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-small text-ink-muted">
                      Stock{" "}
                      <span className="text-ink tabular-nums">{stockQuantityLabel(product)}</span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-baseline gap-1 text-small text-ink-muted">
                      <span>Updated</span>
                      <UpdatedCell product={product} />
                    </span>
                    <ProductRowActions product={product} role={role} />
                  </div>
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
