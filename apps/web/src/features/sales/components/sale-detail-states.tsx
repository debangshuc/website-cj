"use client";

import { CircleAlert, ReceiptText } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { formatDateTime } from "@/lib/format";
import { messageForError, requestIdForError } from "../errors";
import type { SaleDetail } from "../types";

export function SaleDetailLoadingState({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="sale-detail-loading">
      <h1 className="sr-only" id="page-title" tabIndex={-1}>
        Loading sale
      </h1>
      <ColdStartNotice active onRetry={onRetry} />
      <div aria-busy="true" className="flex flex-col gap-4">
        <span className="sr-only" role="status">
          Loading sale
        </span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-72 max-w-full" />
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col gap-3 p-5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </Card>
          <Card className="flex flex-col gap-3 p-5">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-2/3" />
          </Card>
        </div>
        <Card className="p-5">
          <Skeleton className="h-5 w-20" />
          <div className="mt-4 flex flex-col gap-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton className="h-10 w-full" key={index} />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

export function SaleDetailNotFoundState() {
  return (
    <>
      <h1 className="sr-only" id="page-title" tabIndex={-1}>
        Sale not found
      </h1>
      <Card className="overflow-hidden" data-testid="sale-detail-not-found">
        <EmptyState
          action={
            <Button asChild variant="secondary">
              <Link href="/sales">Back to sales</Link>
            </Button>
          }
          description="This sale may have been removed, or the link may be wrong."
          icon={ReceiptText}
          title="Sale not found"
        />
      </Card>
    </>
  );
}

export function SaleDetailErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const requestId = requestIdForError(error);

  return (
    <Card className="p-6" data-testid="sale-detail-error">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-h3 text-ink" id="page-title" tabIndex={-1}>
            Couldn&apos;t load this sale
          </h1>
          <p className="text-small text-ink-muted">
            {messageForError(error, "We couldn't load this sale. Try again.")}
          </p>
          {requestId ? (
            <p className="text-helper text-ink-muted">
              Request ID: <code className="break-all">{requestId}</code>
            </p>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button onClick={onRetry} variant="secondary">
              Retry
            </Button>
            <Button asChild variant="ghost">
              <Link href="/sales">Back to sales</Link>
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Full-width audit banner; the reason is operational, so both roles see it. */
export function SaleVoidedBanner({ sale }: { sale: SaleDetail }) {
  const voidedAt = sale.voided_at ? formatDateTime(sale.voided_at) : "an unknown time";
  const voidedBy = sale.voided_by_name?.trim() || "the Owner";

  return (
    <div
      className="flex flex-col gap-1.5 rounded-lg border border-terracotta-600/40 bg-terracotta-100/50 p-4"
      data-testid="sale-voided-banner"
      role="status"
    >
      <p className="text-body-strong text-terracotta-600">Voided sale</p>
      <p className="text-small text-ink">
        Voided on {voidedAt} by {voidedBy}. Reason: {sale.void_reason ?? "—"}
      </p>
      <p className="text-helper text-ink-muted">
        The sale and its totals are kept for audit, but are excluded from revenue, profit and units
        sold.
      </p>
    </div>
  );
}
