"use client";

import { CheckCircle2, CloudOff } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatPaise } from "@/lib/format";

export interface SaleEntrySuccessProps {
  sale: { id: string; saleCode: string | null; totalPaise: number | null };
  onRecordAnother: () => void;
}

/** Post-submit state. Detail/receipt screens arrive with FE-SAL-03/04. */
export function SaleEntrySuccess({ sale, onRecordAnother }: SaleEntrySuccessProps) {
  return (
    <Card className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 p-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-sage-100 text-sage-700">
        <CheckCircle2 aria-hidden="true" className="size-6" />
      </span>

      <div className="flex flex-col gap-1" role="status">
        <h2 className="text-h2 text-ink">Sale recorded</h2>
        <p className="text-body text-ink-muted">
          {sale.saleCode
            ? `${sale.saleCode} was saved and stock has been updated.`
            : "The sale was saved and stock has been updated."}
        </p>
        {sale.totalPaise !== null ? (
          <p className="text-metric-sm text-ink tabular-nums">{formatPaise(sale.totalPaise)}</p>
        ) : null}
      </div>

      <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
        <Button asChild>
          <Link href={`/sales/${sale.id}`}>View sale</Link>
        </Button>
        <Button onClick={onRecordAnother} variant="secondary">
          Record another sale
        </Button>
        <Button asChild variant="ghost">
          <Link href="/sales">Back to sales</Link>
        </Button>
      </div>

      <p className="text-helper text-ink-muted">
        The receipt download will be available on the sale detail page in a later release.
      </p>
    </Card>
  );
}

export interface SubmitErrorBannerProps {
  message: string;
  requestId: string | null;
  retrying: boolean;
  onRetry?: () => void;
}

export function SubmitErrorBanner({
  message,
  requestId,
  retrying,
  onRetry,
}: SubmitErrorBannerProps) {
  return (
    <div
      className="flex flex-col gap-2 rounded-md border border-terracotta-600/40 bg-terracotta-100/40 p-3 sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <div className="min-w-0">
        <p className="text-small text-ink">{message}</p>
        {requestId ? (
          <p className="mt-0.5 text-helper text-ink-muted">Reference: {requestId}</p>
        ) : null}
      </div>
      {onRetry ? (
        <Button
          className="h-10 shrink-0"
          loading={retrying}
          onClick={onRetry}
          size="sm"
          variant="secondary"
        >
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export interface ColdStartBannerProps {
  retrying: boolean;
  onRetry: () => void;
}

/** Render free tier can cold-start; the cart stays in memory while retrying. */
export function ColdStartBanner({ retrying, onRetry }: ColdStartBannerProps) {
  return (
    <div
      className="flex flex-col gap-2 rounded-md border border-ochre-600/40 bg-ochre-100/60 p-3 sm:flex-row sm:items-center sm:justify-between"
      role="status"
    >
      <div className="flex min-w-0 items-center gap-2">
        <CloudOff aria-hidden="true" className="size-4 shrink-0 text-ochre-700" />
        <p className="text-small text-ink">
          Waking up the server… Your cart is safe. Retry in a moment.
        </p>
      </div>
      <Button
        className="h-10 shrink-0"
        loading={retrying}
        onClick={onRetry}
        size="sm"
        variant="secondary"
      >
        Retry
      </Button>
    </div>
  );
}
