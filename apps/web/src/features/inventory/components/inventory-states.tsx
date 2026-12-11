"use client";

import { Archive, CircleAlert, Package, Search } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { requestIdForError } from "../errors";

export function InventoryLoadingState({
  columnCount,
  onRetry,
  active = true,
}: {
  columnCount: number;
  onRetry?: () => void;
  active?: boolean;
}) {
  return (
    <Card className="overflow-hidden" data-testid="inventory-loading">
      <div aria-busy="true" className="flex flex-col gap-3 p-4">
        <span className="sr-only" role="status">
          Loading products
        </span>
        <ColdStartNotice active={active} onRetry={onRetry} />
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

export interface InventoryErrorStateProps {
  error: unknown;
  onRetry: () => void;
}

export function InventoryErrorState({ error, onRetry }: InventoryErrorStateProps) {
  const requestId = requestIdForError(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : "We couldn't load the inventory. Try again.";

  return (
    <Card className="p-6">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-h3 text-ink">Couldn&apos;t load the inventory</h2>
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

export type InventoryEmptyKind =
  "none" | "search" | "low" | "out" | "category" | "archived" | "page";

const EMPTY_ICONS = {
  none: Package,
  search: Search,
  low: Package,
  out: Package,
  category: Package,
  archived: Archive,
  page: Package,
} as const;

export interface InventoryEmptyStateProps {
  kind: InventoryEmptyKind;
  query?: string;
  action?: ReactNode;
  description?: string;
}

export function InventoryEmptyState({
  kind,
  query,
  action,
  description,
}: InventoryEmptyStateProps) {
  const copy = (() => {
    switch (kind) {
      case "search":
        return {
          title: `No products match “${query ?? ""}”`,
          description: "Try a different name or SKU, or clear the search.",
        };
      case "low":
        return {
          title: "No low-stock products",
          description: "Everything in this filter is above its low-stock threshold.",
        };
      case "out":
        return {
          title: "No out-of-stock products",
          description: "Every product in this filter still has units available.",
        };
      case "archived":
        return {
          title: "No archived products",
          description: "Products you archive will appear here with their history intact.",
        };
      case "category":
        return {
          title: "No products in this category",
          description: "Choose another category or show all products.",
        };
      case "page":
        return {
          title: "No products on this page",
          description: "This page is beyond the current results. Go back to the first page.",
        };
      default:
        return {
          title: "No products yet",
          description: "Add your first product to start tracking stock and sales.",
        };
    }
  })();

  return (
    <Card className="overflow-hidden">
      <EmptyState
        action={action}
        description={description ?? copy.description}
        icon={EMPTY_ICONS[kind]}
        title={copy.title}
      />
    </Card>
  );
}
