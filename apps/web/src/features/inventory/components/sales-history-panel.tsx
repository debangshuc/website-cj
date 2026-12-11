"use client";

import { ReceiptText } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { formatCount, formatDateTime, formatPaise } from "@/lib/format";
import { useProductSales } from "../hooks";
import type { Product, ProductSaleLine } from "../types";
import { HistoryErrorState, HistoryLoadingState, HistoryRefreshError } from "./history-states";

const PAGE_SIZE = 25;

function saleHref(line: ProductSaleLine): string {
  return `/sales/${encodeURIComponent(line.sale_id)}`;
}

function StatusBadge({ status }: { status: ProductSaleLine["status"] }) {
  return status === "void" ? (
    <Badge tone="slate">Voided</Badge>
  ) : (
    <Badge tone="sage">Completed</Badge>
  );
}

function SaleLink({ line }: { line: ProductSaleLine }) {
  return (
    <Link
      className="font-semibold text-ink underline-offset-4 hover:underline"
      href={saleHref(line)}
    >
      {line.sale_code}
    </Link>
  );
}

function SaleCard({ isOwner, line }: { isOwner: boolean; line: ProductSaleLine }) {
  return (
    <Card className="p-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <SaleLink line={line} />
          <time className="text-helper text-ink-muted" dateTime={line.sold_at}>
            {formatDateTime(line.sold_at)}
          </time>
        </div>
        <StatusBadge status={line.status} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-small">
        <div className="flex flex-col">
          <dt className="text-helper text-ink-muted">Quantity</dt>
          <dd className="text-ink tabular-nums">{formatCount(line.quantity)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-helper text-ink-muted">Unit price</dt>
          <dd className="text-ink tabular-nums">{formatPaise(line.unit_price_paise)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-helper text-ink-muted">Line total</dt>
          <dd className="font-semibold text-ink tabular-nums">
            {formatPaise(line.line_total_paise)}
          </dd>
        </div>
        {isOwner && line.unit_cost_paise !== undefined ? (
          <div className="flex flex-col">
            <dt className="text-helper text-ink-muted">Unit cost</dt>
            <dd className="text-ink tabular-nums">{formatPaise(line.unit_cost_paise)}</dd>
          </div>
        ) : null}
        {isOwner && line.line_cost_paise !== undefined ? (
          <div className="flex flex-col">
            <dt className="text-helper text-ink-muted">Line cost</dt>
            <dd className="text-ink tabular-nums">{formatPaise(line.line_cost_paise)}</dd>
          </div>
        ) : null}
        {isOwner && line.line_profit_paise !== undefined ? (
          <div className="flex flex-col">
            <dt className="text-helper text-ink-muted">Line profit</dt>
            <dd
              className={
                line.line_profit_paise < 0
                  ? "font-semibold text-terracotta-600 tabular-nums"
                  : "font-semibold text-ink tabular-nums"
              }
            >
              {formatPaise(line.line_profit_paise)}
            </dd>
          </div>
        ) : null}
      </dl>
    </Card>
  );
}

export interface SalesHistoryPanelProps {
  product: Product;
  isOwner: boolean;
}

/**
 * Sales history tab (08-screens/04 §1.4). Owner sees cost and profit; Staff
 * sees quantity, price, line total and status only.
 */
export function SalesHistoryPanel({ product, isOwner }: SalesHistoryPanelProps) {
  const { api, user } = useAuth();
  const [page, setPage] = useState(1);
  const query = useProductSales(api, product.id, page, PAGE_SIZE, {
    enabled: Boolean(user),
  });

  const lines = query.data?.data ?? [];
  const meta = query.data?.meta;
  const loading = query.isPending && !query.data;
  const endpointMissing =
    query.isError && query.error instanceof ApiError && query.error.status === 404;

  if (loading) {
    return (
      <HistoryLoadingState
        columns={isOwner ? 9 : 6}
        label="Loading sales history"
        onRetry={() => void query.refetch()}
      />
    );
  }

  if (endpointMissing && !query.data) {
    return (
      <Card className="overflow-hidden">
        <EmptyState
          action={
            <Button onClick={() => void query.refetch()} size="sm" variant="secondary">
              Retry
            </Button>
          }
          description="Sales history will appear here once the sales history endpoint is enabled."
          icon={ReceiptText}
          title="Sales history isn't available yet."
        />
      </Card>
    );
  }

  if (query.isError && !query.data) {
    return (
      <HistoryErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        title="Couldn't load sales history"
      />
    );
  }

  if (meta && meta.total === 0) {
    return (
      <Card className="overflow-hidden">
        <EmptyState
          description="Completed and voided sale lines will appear here."
          icon={ReceiptText}
          title="This product has not been sold yet."
        />
      </Card>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {query.isError ? (
        <HistoryRefreshError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}

      <div className="hidden min-w-0 md:block" data-testid="sales-history-table">
        <Table caption="Product sales history">
          <TableHeader>
            <TableRow>
              <TableHead>Sale code</TableHead>
              <TableHead>Date</TableHead>
              <TableHead numeric>Quantity</TableHead>
              <TableHead numeric>Unit price</TableHead>
              <TableHead numeric>Line total</TableHead>
              {isOwner ? (
                <>
                  <TableHead numeric>Unit cost</TableHead>
                  <TableHead numeric>Line cost</TableHead>
                  <TableHead numeric>Line profit</TableHead>
                </>
              ) : null}
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.id}>
                <TableCell>
                  <SaleLink line={line} />
                </TableCell>
                <TableCell>
                  <time className="text-small whitespace-nowrap" dateTime={line.sold_at}>
                    {formatDateTime(line.sold_at)}
                  </time>
                </TableCell>
                <TableCell numeric>{formatCount(line.quantity)}</TableCell>
                <TableCell numeric>{formatPaise(line.unit_price_paise)}</TableCell>
                <TableCell className="font-semibold" numeric>
                  {formatPaise(line.line_total_paise)}
                </TableCell>
                {isOwner ? (
                  <>
                    <TableCell numeric>
                      {line.unit_cost_paise !== undefined ? formatPaise(line.unit_cost_paise) : "—"}
                    </TableCell>
                    <TableCell numeric>
                      {line.line_cost_paise !== undefined ? formatPaise(line.line_cost_paise) : "—"}
                    </TableCell>
                    <TableCell
                      className={
                        line.line_profit_paise !== undefined && line.line_profit_paise < 0
                          ? "font-semibold text-terracotta-600"
                          : "font-semibold"
                      }
                      numeric
                    >
                      {line.line_profit_paise !== undefined
                        ? formatPaise(line.line_profit_paise)
                        : "—"}
                    </TableCell>
                  </>
                ) : null}
                <TableCell>
                  <StatusBadge status={line.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="flex min-w-0 flex-col gap-3 md:hidden" data-testid="sales-history-cards">
        {lines.map((line) => (
          <li key={line.id}>
            <SaleCard isOwner={isOwner} line={line} />
          </li>
        ))}
      </ul>

      {meta ? (
        <Pagination
          onPageChange={setPage}
          page={meta.page}
          pageSize={PAGE_SIZE}
          total={meta.total}
        />
      ) : null}
    </div>
  );
}
