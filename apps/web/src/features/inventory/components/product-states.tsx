"use client";

import { CircleAlert, Package, PackageX } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { messageForError, requestIdForError } from "../errors";

export function ProductDetailLoadingState({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="product-detail-loading">
      <h1 className="sr-only" id="page-title" tabIndex={-1}>
        Loading product
      </h1>
      <ColdStartNotice active onRetry={onRetry} />
      <div aria-busy="true" className="flex flex-col gap-4">
        <span className="sr-only" role="status">
          Loading product
        </span>
        <Skeleton className="h-4 w-24" />
        <div className="flex items-center gap-4">
          <Skeleton className="size-[72px] shrink-0" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-7 w-64 max-w-full" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-52" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <Card className="flex flex-col gap-3 p-5" key={index}>
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-6 w-28" />
            </Card>
          ))}
        </div>
        <Card className="p-5">
          <Skeleton className="h-4 w-32" />
          <div className="mt-3 flex flex-col gap-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </Card>
      </div>
    </div>
  );
}

export function ProductNotFoundState() {
  return (
    <>
      <h1 className="sr-only" id="page-title" tabIndex={-1}>
        Product not found
      </h1>
      <Card className="overflow-hidden" data-testid="product-not-found">
        <EmptyState
          action={
            <Button asChild variant="secondary">
              <Link href="/inventory">Back to inventory</Link>
            </Button>
          }
          description="The product may have been removed, or the link may be wrong."
          icon={PackageX}
          title="Product not found"
        />
      </Card>
    </>
  );
}

export function ProductDetailErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const requestId = requestIdForError(error);

  return (
    <Card className="p-6" data-testid="product-detail-error">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-h3 text-ink" id="page-title" tabIndex={-1}>
            Couldn&apos;t load this product
          </h1>
          <p className="text-small text-ink-muted">{messageForError(error)}</p>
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
              <Link href="/inventory">Back to inventory</Link>
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function ProductFormLoadingState() {
  return (
    <Card className="p-6" data-testid="product-form-loading">
      <h1 className="sr-only" id="page-title" tabIndex={-1}>
        Loading product
      </h1>
      <div aria-busy="true" className="flex flex-col gap-4">
        <span className="sr-only" role="status">
          Loading product
        </span>
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {Array.from({ length: 8 }, (_, index) => (
            <div className="flex flex-col gap-2" key={index}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function ProductFormLoadErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const requestId = requestIdForError(error);

  return (
    <Card className="p-6" data-testid="product-form-error">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <Package aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-h2 text-ink" id="page-title">
            Couldn&apos;t load this product
          </h1>
          <p className="text-small text-ink-muted">{messageForError(error)}</p>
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
              <Link href="/inventory">Back to inventory</Link>
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
