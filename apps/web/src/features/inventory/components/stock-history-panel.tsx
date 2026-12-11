"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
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
import { formatCount, formatDateTime, formatPaise } from "@/lib/format";
import { useProductMovements } from "../hooks";
import {
  adjustmentReasonLabel,
  formatStockDelta,
  movementTypeInfo,
  type MovementTypeInfo,
} from "../stock";
import type { Product, StockMovement } from "../types";
import { HistoryErrorState, HistoryLoadingState, HistoryRefreshError } from "./history-states";

const PAGE_SIZE = 25;

function MovementBadge({ info }: { info: MovementTypeInfo }) {
  return (
    <Badge
      className={info.outline ? "border border-sage-600 bg-transparent text-sage-700" : undefined}
      tone={info.tone}
    >
      {info.label}
    </Badge>
  );
}

function TypeCell({ movement }: { movement: StockMovement }) {
  const info = movementTypeInfo(movement.movement_type);

  return (
    <div className="flex flex-col items-start gap-1">
      <MovementBadge info={info} />
      {movement.sale_id ? (
        <Link
          className="text-helper font-semibold text-sage-700 underline-offset-4 hover:underline"
          href={`/sales/${encodeURIComponent(movement.sale_id)}`}
        >
          {movement.sale_code ?? "View sale"}
        </Link>
      ) : movement.sale_code ? (
        <span className="text-helper text-ink-muted">{movement.sale_code}</span>
      ) : null}
    </div>
  );
}

function ReasonNoteCell({ movement }: { movement: StockMovement }) {
  const reason = movement.reason ? adjustmentReasonLabel(movement.reason) : null;
  const note = movement.note?.trim() ? movement.note.trim() : null;

  if (!reason && !note) {
    return <span className="text-ink-muted">—</span>;
  }

  return (
    <div className="flex min-w-0 flex-col">
      {reason ? <span className="text-small text-ink">{reason}</span> : null}
      {note ? <span className="text-helper break-words text-ink-muted">{note}</span> : null}
    </div>
  );
}

function UnitCostCell({ isOwner, movement }: { isOwner: boolean; movement: StockMovement }) {
  if (!isOwner || movement.unit_cost_paise === undefined || movement.unit_cost_paise === null) {
    return <span className="text-ink-muted">—</span>;
  }

  return <>{formatPaise(movement.unit_cost_paise)}</>;
}

function MovementCard({ isOwner, movement }: { isOwner: boolean; movement: StockMovement }) {
  const info = movementTypeInfo(movement.movement_type);

  return (
    <Card className="p-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <time className="text-small font-semibold text-ink" dateTime={movement.created_at}>
            {formatDateTime(movement.created_at)}
          </time>
          <p className="text-helper text-ink-muted">By {movement.created_by_name}</p>
        </div>
        <MovementBadge info={info} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-small">
        <div className="flex flex-col">
          <dt className="text-helper text-ink-muted">Change</dt>
          <dd className="font-semibold text-ink tabular-nums">
            {formatStockDelta(movement.quantity_delta)}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-helper text-ink-muted">Balance after</dt>
          <dd className="text-ink tabular-nums">{formatCount(movement.balance_after)}</dd>
        </div>
        {isOwner && movement.unit_cost_paise !== undefined && movement.unit_cost_paise !== null ? (
          <div className="flex flex-col">
            <dt className="text-helper text-ink-muted">Unit cost</dt>
            <dd className="text-ink tabular-nums">{formatPaise(movement.unit_cost_paise)}</dd>
          </div>
        ) : null}
      </dl>

      {movement.reason || movement.note ? (
        <div className="mt-3 border-t border-border pt-2">
          <ReasonNoteCell movement={movement} />
        </div>
      ) : null}

      {movement.sale_id ? (
        <Link
          className="mt-2 inline-flex text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
          href={`/sales/${encodeURIComponent(movement.sale_id)}`}
        >
          {movement.sale_code ?? "View sale"}
        </Link>
      ) : null}
    </Card>
  );
}

export interface StockHistoryPanelProps {
  product: Product;
  isOwner: boolean;
}

/**
 * Stock history tab (08-screens/04 §1.4). Movements are newest first and
 * paginated 25; Staff never receives or renders unit cost.
 */
export function StockHistoryPanel({ product, isOwner }: StockHistoryPanelProps) {
  const { api, user } = useAuth();
  const [page, setPage] = useState(1);
  const query = useProductMovements(api, product.id, page, PAGE_SIZE, {
    enabled: Boolean(user),
  });

  const movements = query.data?.data ?? [];
  const meta = query.data?.meta;
  const loading = query.isPending && !query.data;

  if (loading) {
    return (
      <HistoryLoadingState
        columns={isOwner ? 7 : 6}
        label="Loading stock history"
        onRetry={() => void query.refetch()}
      />
    );
  }

  if (query.isError && !query.data) {
    return (
      <HistoryErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        title="Couldn't load stock history"
      />
    );
  }

  if (meta && meta.total === 0) {
    return (
      <Card className="overflow-hidden">
        <EmptyState
          description="Opening stock and every restock, sale, void and adjustment will appear here."
          icon={History}
          title="No stock movements yet."
        />
      </Card>
    );
  }

  const latest = movements[0];
  const ledgerMismatch =
    page === 1 && latest !== undefined && latest.balance_after !== product.stock_quantity;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {query.isError ? (
        <HistoryRefreshError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}

      {ledgerMismatch ? (
        <div
          className="rounded-md border border-ochre-100 bg-ochre-100 p-3 text-small text-ochre-700"
          role="status"
        >
          <p className="font-semibold">The movement ledger and stored stock disagree.</p>
          <p>
            The latest movement says {formatCount(latest.balance_after)} units but the product
            record says {formatCount(product.stock_quantity)}. Contact support before adjusting
            stock; this history is not recalculated automatically.
          </p>
        </div>
      ) : null}

      <div className="hidden min-w-0 md:block" data-testid="stock-history-table">
        <Table caption="Stock history">
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              <TableHead numeric>Change</TableHead>
              <TableHead numeric>Balance after</TableHead>
              <TableHead>Reason/Note</TableHead>
              <TableHead>By</TableHead>
              {isOwner ? <TableHead numeric>Unit cost</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {movements.map((movement) => (
              <TableRow key={movement.id}>
                <TableCell>
                  <time className="text-small whitespace-nowrap" dateTime={movement.created_at}>
                    {formatDateTime(movement.created_at)}
                  </time>
                </TableCell>
                <TableCell>
                  <TypeCell movement={movement} />
                </TableCell>
                <TableCell className="font-semibold" numeric>
                  {formatStockDelta(movement.quantity_delta)}
                </TableCell>
                <TableCell numeric>{formatCount(movement.balance_after)}</TableCell>
                <TableCell>
                  <ReasonNoteCell movement={movement} />
                </TableCell>
                <TableCell>
                  <span className="text-small">{movement.created_by_name}</span>
                </TableCell>
                {isOwner ? (
                  <TableCell numeric>
                    <UnitCostCell isOwner={isOwner} movement={movement} />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="flex min-w-0 flex-col gap-3 md:hidden" data-testid="stock-history-cards">
        {movements.map((movement) => (
          <li key={movement.id}>
            <MovementCard isOwner={isOwner} movement={movement} />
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
