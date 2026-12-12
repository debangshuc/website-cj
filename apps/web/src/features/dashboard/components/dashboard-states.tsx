"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api";

function KpiCardSkeleton() {
  return (
    <div className="flex min-h-[132px] flex-col gap-3 rounded-lg border border-border bg-surface-raised p-5 shadow-neu-sm">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-7 w-32" />
      <Skeleton className="h-3 w-40" />
    </div>
  );
}

function ListCardSkeleton({ rows }: { rows: number }) {
  return (
    <Card className="flex min-h-[320px] flex-col">
      <div className="flex items-center justify-between gap-3 p-5 pb-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-16" />
      </div>
      <div className="flex flex-col gap-4 px-5 py-2">
        {Array.from({ length: rows }, (_, index) => (
          <div className="flex items-center gap-3" key={index}>
            <Skeleton className="size-8 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Header, KPI, alert, chart and list placeholders at their final heights. */
export function DashboardSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5" role="status">
      <span className="sr-only">Loading dashboard</span>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      <Card className="p-5">
        <Skeleton className="mb-4 h-4 w-40" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div className="flex flex-col gap-2" key={index}>
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-12" />
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-12">
        <div className="order-2 md:order-1 xl:col-span-8">
          <Card className="flex min-h-[340px] flex-col gap-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-8 w-52" />
            </div>
            <Skeleton className="min-h-[240px] w-full flex-1" />
            <SkeletonText lines={2} />
          </Card>
        </div>
        <div className="order-1 md:order-2 xl:col-span-4">
          <ListCardSkeleton rows={4} />
        </div>
        <div className="order-3 xl:col-span-7">
          <ListCardSkeleton rows={5} />
        </div>
        <div className="order-4 xl:col-span-5">
          <ListCardSkeleton rows={5} />
        </div>
      </div>
    </div>
  );
}

export interface DashboardErrorStateProps {
  error: unknown;
  onRetry: () => void;
}

export function DashboardErrorState({ error, onRetry }: DashboardErrorStateProps) {
  const apiError = error instanceof ApiError ? error : null;
  const message =
    apiError?.message ?? "The dashboard couldn't load. Check your connection and try again.";

  return (
    <Card className="flex flex-col items-start gap-3 border-terracotta-600/40 p-6" role="alert">
      <span className="flex size-10 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
        <AlertTriangle aria-hidden="true" className="size-5" />
      </span>
      <h2 className="text-h2 text-ink">Dashboard didn&apos;t load</h2>
      <p className="text-body text-ink-muted">{message}</p>
      {apiError?.requestId ? (
        <p className="text-helper text-ink-muted">
          Request ID: <code className="font-mono text-ink">{apiError.requestId}</code>
        </p>
      ) : null}
      <Button onClick={onRetry} variant="secondary">
        Retry
      </Button>
    </Card>
  );
}
