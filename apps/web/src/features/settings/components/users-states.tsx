"use client";

import { CircleAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { requestIdForError } from "../errors";

export function UsersLoadingState({ onRetry }: { onRetry: () => void }) {
  return (
    <Card data-testid="users-loading">
      <div aria-busy="true" className="flex flex-col gap-4 p-5">
        <span className="sr-only" role="status">
          Loading users
        </span>
        <ColdStartNotice active onRetry={onRetry} />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <TableSkeleton columns={6} rows={4} />
      </div>
    </Card>
  );
}

export interface UsersErrorStateProps {
  error: unknown;
  onRetry: () => void;
}

export function UsersErrorState({ error, onRetry }: UsersErrorStateProps) {
  const requestId = requestIdForError(error);
  const message =
    error instanceof Error && error.message
      ? error.message
      : "We couldn't load your team. Try again.";

  return (
    <Card className="p-6" data-testid="users-error">
      <div className="flex items-start gap-3" role="alert">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <CircleAlert aria-hidden="true" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h2 className="text-h3 text-ink">Couldn&apos;t load users</h2>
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

export function UsersEmptyState({ onInvite }: { onInvite: (trigger: HTMLButtonElement) => void }) {
  return (
    <Card className="overflow-hidden">
      <EmptyState
        action={
          <Button onClick={(event) => onInvite(event.currentTarget)}>Invite your first user</Button>
        }
        description="Invite the people who record sales and manage stock. Public signup is disabled, so everyone joins from here."
        icon={Users}
        title="No users yet"
      />
    </Card>
  );
}
