"use client";

import { SearchX, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { messageForError } from "../errors";
import type { SettingsNotify } from "../types";
import { useResendInvite, useUsers } from "../users-hooks";
import {
  activeOwnerCount,
  INVITE_NOT_PENDING_MESSAGE,
  markResendAvailable,
  resendAvailableAtFor,
  resendSecondsRemaining,
  type ManagedUser,
} from "../users";
import { ChangeUserRoleDialog } from "./change-user-role-dialog";
import { ChangeUserStatusDialog, type UserStatusMode } from "./change-user-status-dialog";
import { InviteUserDialog } from "./invite-user-dialog";
import { UsersTable } from "./users-table";
import { UsersEmptyState, UsersErrorState, UsersLoadingState } from "./users-states";

/** Search appears once the team is larger than a handful (10-settings.md §7.1). */
const SEARCH_THRESHOLD = 5;

interface StatusTarget {
  user: ManagedUser;
  mode: UserStatusMode;
}

export interface UsersSectionProps {
  notify: SettingsNotify;
}

export function UsersSection({ notify }: UsersSectionProps) {
  const { api, user: actor } = useAuth();
  const usersQuery = useUsers(api);
  const resendMutation = useResendInvite(api);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleTarget, setRoleTarget] = useState<ManagedUser | null>(null);
  const [statusTarget, setStatusTarget] = useState<StatusTarget | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const [search, setSearch] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Date.now());

  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const activeOwners = activeOwnerCount(users);
  const actorId = actor?.id ?? "";

  const throttled = useMemo(
    () => users.some((user) => resendSecondsRemaining(resendAvailableAtFor(user.id), clock) > 0),
    [clock, users],
  );

  useEffect(() => {
    if (!throttled) {
      return;
    }

    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [throttled]);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return users;
    }

    return users.filter(
      (user) =>
        user.full_name.toLowerCase().includes(query) || user.email.toLowerCase().includes(query),
    );
  }, [search, users]);

  function rememberFocus(trigger?: HTMLElement | null) {
    setReturnFocus(
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    );
  }

  function resendSecondsFor(user: ManagedUser): number {
    return resendSecondsRemaining(resendAvailableAtFor(user.id), clock);
  }

  async function handleResend(user: ManagedUser) {
    setActionError(null);

    if (resendSecondsFor(user) > 0) {
      return;
    }

    try {
      await resendMutation.mutateAsync(user.id);
      markResendAvailable(user.id);
      setClock(Date.now());
      notify("Invite resent");
    } catch (error) {
      if (error instanceof ApiError && error.code === "INVITE_NOT_PENDING") {
        setActionError(INVITE_NOT_PENDING_MESSAGE);
        void usersQuery.refetch();
        return;
      }

      const message = messageForError(error);
      setActionError(message);
      notify(message, "error");
    }
  }

  if (usersQuery.isPending) {
    return <UsersLoadingState onRetry={() => void usersQuery.refetch()} />;
  }

  if (usersQuery.isError && !usersQuery.data) {
    return <UsersErrorState error={usersQuery.error} onRetry={() => void usersQuery.refetch()} />;
  }

  if (users.length === 0) {
    return (
      <>
        <UsersEmptyState
          onInvite={(trigger) => {
            rememberFocus(trigger);
            setInviteOpen(true);
          }}
        />
        {inviteOpen ? (
          <InviteUserDialog
            onClose={() => setInviteOpen(false)}
            onInvited={(message) => {
              setInviteOpen(false);
              notify(message);
            }}
            returnFocus={returnFocus}
            users={users}
          />
        ) : null}
      </>
    );
  }

  return (
    <>
      <section
        aria-labelledby="users-heading"
        className="flex flex-col gap-4"
        data-testid="users-section"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-h3 text-ink" id="users-heading">
              Users
            </h2>
            <p className="text-small text-ink-muted">
              Invite your team, change roles and deactivate accounts without touching passwords. The
              current user is marked You; you cannot change your own role or deactivate yourself.
            </p>
          </div>
          <Button
            className="h-11 w-full sm:h-10 sm:w-auto"
            leadingIcon={<UserPlus aria-hidden="true" className="size-4" />}
            onClick={(event) => {
              rememberFocus(event.currentTarget);
              setInviteOpen(true);
            }}
          >
            Invite user
          </Button>
        </div>

        <div className="flex flex-col gap-4">
          {actionError ? (
            <p
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              {actionError}
            </p>
          ) : null}

          {users.length > SEARCH_THRESHOLD ? (
            <SearchInput
              className="max-w-sm"
              label="Search users"
              onChange={setSearch}
              placeholder="Search by name or email"
              value={search}
            />
          ) : null}

          {filteredUsers.length === 0 ? (
            <div data-testid="users-no-results">
              <EmptyState
                action={
                  <Button onClick={() => setSearch("")} variant="secondary">
                    Clear search
                  </Button>
                }
                description="Try a different name or email address."
                icon={SearchX}
                title={`No users match “${search.trim()}”`}
              />
            </div>
          ) : (
            <UsersTable
              actionsDisabled={resendMutation.isPending}
              actorId={actorId}
              onDeactivate={(user, trigger) => {
                rememberFocus(trigger);
                setStatusTarget({ user, mode: "deactivate" });
              }}
              onReactivate={(user, trigger) => {
                rememberFocus(trigger);
                setStatusTarget({ user, mode: "reactivate" });
              }}
              onResend={(user) => void handleResend(user)}
              onRoleChange={(user, trigger) => {
                rememberFocus(trigger);
                setRoleTarget(user);
              }}
              resendSecondsFor={resendSecondsFor}
              users={filteredUsers}
            />
          )}
        </div>
      </section>

      {inviteOpen ? (
        <InviteUserDialog
          onClose={() => setInviteOpen(false)}
          onInvited={(message) => {
            setInviteOpen(false);
            notify(message);
          }}
          returnFocus={returnFocus}
          users={users}
        />
      ) : null}

      {roleTarget ? (
        <ChangeUserRoleDialog
          activeOwners={activeOwners}
          actorId={actorId}
          onChanged={(message) => {
            setRoleTarget(null);
            notify(message);
          }}
          onClose={() => setRoleTarget(null)}
          returnFocus={returnFocus}
          user={roleTarget}
        />
      ) : null}

      {statusTarget ? (
        <ChangeUserStatusDialog
          activeOwners={activeOwners}
          actorId={actorId}
          mode={statusTarget.mode}
          onChanged={(message) => {
            setStatusTarget(null);
            notify(message);
          }}
          onClose={() => setStatusTarget(null)}
          returnFocus={returnFocus}
          user={statusTarget.user}
        />
      ) : null}
    </>
  );
}
