"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export const COLD_START_WAKE_MS = 3_000;
export const COLD_START_RETRY_MS = 15_000;
export const COLD_START_TIMEOUT_MS = 60_000;

type ColdStartStage = 0 | 1 | 2 | 3;

/**
 * Render's free tier can sleep for 30–60 s. The request stays in flight while
 * the UI explains the wait, offers Retry after 15 s and admits the timeout at
 * 60 s (08-screens/11-system-states.md §2).
 */
function useColdStartStage(active: boolean): ColdStartStage {
  const [stage, setStage] = useState<ColdStartStage>(0);

  useEffect(() => {
    if (!active) {
      return;
    }

    const reset = window.setTimeout(() => setStage(0), 0);
    const wake = window.setTimeout(() => setStage(1), COLD_START_WAKE_MS);
    const retry = window.setTimeout(() => setStage(2), COLD_START_RETRY_MS);
    const timeout = window.setTimeout(() => setStage(3), COLD_START_TIMEOUT_MS);

    return () => {
      window.clearTimeout(reset);
      window.clearTimeout(wake);
      window.clearTimeout(retry);
      window.clearTimeout(timeout);
    };
  }, [active]);

  return active ? stage : 0;
}

export interface ColdStartNoticeProps {
  active: boolean;
  onRetry?: () => void;
}

export function ColdStartNotice({ active, onRetry }: ColdStartNoticeProps) {
  const stage = useColdStartStage(active);

  if (!active || stage === 0) {
    return null;
  }

  const message =
    stage === 3
      ? "The server took too long to respond. Try again."
      : "Waking up the server… This can take up to a minute on the free plan.";

  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-3 rounded-md border border-ochre-100 bg-ochre-100 p-3 text-small text-ochre-700 sm:flex-row sm:items-center sm:justify-between"
      data-cold-start-stage={stage}
      role="status"
    >
      <p className="flex items-start gap-2">
        <LoaderCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin" />
        <span>{message}</span>
      </p>
      {stage >= 2 && onRetry ? (
        <Button className="self-start sm:self-auto" onClick={onRetry} size="sm" variant="secondary">
          Retry
        </Button>
      ) : null}
    </div>
  );
}
