"use client";

import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { requestIdForError } from "../errors";

export interface HistoryLoadingStateProps {
  label: string;
  columns: number;
  onRetry?: () => void;
}

/** Shared loading state for the stock and sales history tabs. */
export function HistoryLoadingState({ label, columns, onRetry }: HistoryLoadingStateProps) {
  return (
    <div aria-busy="true" className="flex flex-col gap-3" data-testid="history-loading">
      <span className="sr-only" role="status">
        {label}
      </span>
      <ColdStartNotice active onRetry={onRetry} />
      <div className="flex items-center gap-4">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-4 w-20" />
      </div>
      <TableSkeleton columns={columns} rows={5} />
    </div>
  );
}

export interface HistoryErrorStateProps {
  title: string;
  error: unknown;
  onRetry: () => void;
}

export function HistoryErrorState({ title, error, onRetry }: HistoryErrorStateProps) {
  const requestId = requestIdForError(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : "We couldn't load this history. Try again.";

  return (
    <Card className="p-5" role="alert">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-h3 text-ink">{title}</h3>
          <p className="text-small text-ink-muted">{message}</p>
          {requestId ? (
            <p className="text-helper text-ink-muted">
              Request ID: <code className="break-all">{requestId}</code>
            </p>
          ) : null}
          <Button className="mt-1 self-start" onClick={onRetry} size="sm" variant="secondary">
            Retry
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** Refetch failures keep the last page visible and offer one retry. */
export function HistoryRefreshError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Card className="border-terracotta-600/40 p-3" role="alert">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-small text-ink">
          This history couldn&apos;t refresh. Showing the last results.
        </p>
        <Button onClick={onRetry} size="sm" variant="secondary">
          Retry
        </Button>
      </div>
      {requestIdForError(error) ? (
        <p className="mt-1 text-helper text-ink-muted">Request ID: {requestIdForError(error)}</p>
      ) : null}
    </Card>
  );
}
