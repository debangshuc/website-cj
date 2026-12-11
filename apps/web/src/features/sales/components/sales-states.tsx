"use client";

import { CircleAlert, ReceiptText, Search } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { requestIdForError } from "../errors";

export function SalesLoadingState({
  columnCount,
  onRetry,
}: {
  columnCount: number;
  onRetry?: () => void;
}) {
  return (
    <Card className="overflow-hidden" data-testid="sales-loading">
      <div aria-busy="true" className="flex flex-col gap-3 p-4">
        <span className="sr-only" role="status">
          Loading sales
        </span>
        <ColdStartNotice active onRetry={onRetry} />
        <div className="flex items-center gap-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
        <TableSkeleton columns={columnCount} rows={6} />
      </div>
    </Card>
  );
}

export interface SalesErrorStateProps {
  error: unknown;
  onRetry: () => void;
}

export function SalesErrorState({ error, onRetry }: SalesErrorStateProps) {
  const requestId = requestIdForError(error);
  const message =
    error instanceof Error && error.message ? error.message : "We couldn't load sales. Try again.";

  return (
    <Card className="p-6">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-h3 text-ink">Couldn&apos;t load sales</h2>
          <p className="text-small text-ink-muted">{message}</p>
          {requestId ? (
            <p className="text-helper text-ink-muted">
              Request ID: <code className="break-all">{requestId}</code>
            </p>
          ) : null}
          <Button className="mt-1 self-start" onClick={onRetry} variant="secondary">
            Retry
          </Button>
        </div>
      </div>
    </Card>
  );
}

export type SalesEmptyKind = "none" | "range" | "filters" | "page";

const EMPTY_ICONS = {
  none: ReceiptText,
  range: ReceiptText,
  filters: Search,
  page: ReceiptText,
} as const;

export interface SalesEmptyStateProps {
  kind: SalesEmptyKind;
  action?: ReactNode;
}

export function SalesEmptyState({ kind, action }: SalesEmptyStateProps) {
  const copy = (() => {
    switch (kind) {
      case "range":
        return {
          title: "No sales in this period",
          description: "Choose a wider date range or return to the last 30 days.",
        };
      case "filters":
        return {
          title: "No sales match your filters",
          description: "Try a different search, payment method, status or product.",
        };
      case "page":
        return {
          title: "No sales on this page",
          description: "This page is beyond the current results. Go back to the first page.",
        };
      default:
        return {
          title: "No sales recorded yet",
          description: "Recorded sales and totals will appear here for both Owner and Staff.",
        };
    }
  })();

  return (
    <Card className="overflow-hidden">
      <EmptyState
        action={action}
        description={copy.description}
        icon={EMPTY_ICONS[kind]}
        title={copy.title}
      />
    </Card>
  );
}
