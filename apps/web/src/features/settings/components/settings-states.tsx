"use client";

import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { requestIdForError } from "../errors";

export function SettingsLoadingState({ onRetry }: { onRetry: () => void }) {
  return (
    <Card data-testid="settings-loading">
      <div aria-busy="true" className="flex flex-col gap-5 p-5">
        <span className="sr-only" role="status">
          Loading settings
        </span>
        <ColdStartNotice active onRetry={onRetry} />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-40" />
          <SkeletonText lines={2} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
        <Skeleton className="h-24 w-full" />
        <div className="flex justify-end">
          <Skeleton className="h-10 w-28" />
        </div>
      </div>
    </Card>
  );
}

export interface SettingsErrorStateProps {
  error: unknown;
  onRetry: () => void;
}

export function SettingsErrorState({ error, onRetry }: SettingsErrorStateProps) {
  const requestId = requestIdForError(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : "We couldn't load your settings. Try again.";

  return (
    <Card className="p-6" data-testid="settings-error">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-h3 text-ink">Couldn&apos;t load settings</h2>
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
