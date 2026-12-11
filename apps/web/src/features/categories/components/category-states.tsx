"use client";

import { CircleAlert, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { requestIdForError } from "../errors";
import { ColdStartNotice } from "@/components/system/cold-start-notice";

export function CategoriesLoadingState({
  onRetry,
  active = true,
}: {
  onRetry?: () => void;
  active?: boolean;
}) {
  return (
    <Card className="overflow-hidden" data-testid="categories-loading">
      <div aria-busy="true" className="flex flex-col gap-3 p-4">
        <span className="sr-only" role="status">
          Loading categories
        </span>
        <ColdStartNotice active={active} onRetry={onRetry} />
        <div className="flex items-center gap-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
        <TableSkeleton columns={5} rows={5} />
      </div>
    </Card>
  );
}

export interface CategoriesErrorStateProps {
  error: unknown;
  onRetry: () => void;
}

export function CategoriesErrorState({ error, onRetry }: CategoriesErrorStateProps) {
  const requestId = requestIdForError(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : "We couldn't load the categories. Try again.";

  return (
    <Card className="p-6">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-h3 text-ink">Couldn&apos;t load categories</h2>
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

export function CategoriesEmptyState({ onAdd }: { onAdd: (trigger: HTMLButtonElement) => void }) {
  return (
    <Card className="overflow-hidden">
      <EmptyState
        action={
          <Button onClick={(event) => onAdd(event.currentTarget)}>Add your first category</Button>
        }
        description="Categories group products in the inventory filters and product forms. Add one to get started."
        icon={Tags}
        title="No categories yet"
      />
    </Card>
  );
}
