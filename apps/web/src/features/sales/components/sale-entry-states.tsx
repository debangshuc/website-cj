"use client";

import { CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";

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
