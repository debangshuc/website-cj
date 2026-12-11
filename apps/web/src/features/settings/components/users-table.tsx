"use client";

import { MoreHorizontal, PowerOff, RotateCcw, Send, UserCog } from "lucide-react";
import { useRef } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatDateTime, formatRelativeTime } from "@/lib/format";
import { ROLE_LABELS, STATUS_LABELS, type ManagedUser } from "../users";

const STATUS_TONES: Record<ManagedUser["status"], BadgeTone> = {
  active: "sage",
  invited: "ochre",
  inactive: "slate",
};

function RoleBadge({ role }: { role: ManagedUser["role"] }) {
  return <Badge tone={role === "owner" ? "sage" : "slate"}>{ROLE_LABELS[role]}</Badge>;
}

function StatusBadge({ status }: { status: ManagedUser["status"] }) {
  return (
    <Badge dot tone={STATUS_TONES[status]}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

function LastSeen({ user }: { user: ManagedUser }) {
  if (!user.last_seen_at) {
    return (
      <span aria-label="Not seen yet" className="text-small text-ink-muted">
        —
      </span>
    );
  }

  return (
    <span className="text-small text-ink-muted" title={formatDateTime(user.last_seen_at)}>
      {formatRelativeTime(user.last_seen_at)}
    </span>
  );
}

interface StatusDetailProps {
  user: ManagedUser;
  resendSeconds: number;
}

function StatusDetail({ user, resendSeconds }: StatusDetailProps) {
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge status={user.status} />
      {user.status === "invited" ? (
        <span className="text-helper text-ink-muted">Invited {formatDate(user.created_at)}</span>
      ) : null}
      {user.status === "invited" && resendSeconds > 0 ? (
        <span className="text-helper text-ink-muted">Resend available in {resendSeconds}s</span>
      ) : null}
    </div>
  );
}

export interface UserRowActionsProps {
  user: ManagedUser;
  isSelf: boolean;
  resendSeconds: number;
  disabled?: boolean;
  onRoleChange: (user: ManagedUser, trigger: HTMLButtonElement | null) => void;
  onDeactivate: (user: ManagedUser, trigger: HTMLButtonElement | null) => void;
  onReactivate: (user: ManagedUser, trigger: HTMLButtonElement | null) => void;
  onResend: (user: ManagedUser) => void;
}

function UserRowActions({
  user,
  isSelf,
  resendSeconds,
  disabled = false,
  onRoleChange,
  onDeactivate,
  onReactivate,
  onResend,
}: UserRowActionsProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const nextRole = user.role === "owner" ? "staff" : "owner";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`Actions for ${user.full_name}`}
          className="size-11 px-0 sm:size-10"
          disabled={disabled}
          ref={triggerRef}
          variant="ghost"
        >
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {isSelf ? (
          <DropdownMenuItem disabled icon={<UserCog aria-hidden="true" className="size-4" />}>
            Change role — not available for you
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            icon={<UserCog aria-hidden="true" className="size-4" />}
            onSelect={() => onRoleChange(user, triggerRef.current)}
          >
            {nextRole === "owner" ? "Make owner" : "Make staff"}
          </DropdownMenuItem>
        )}

        {user.status === "active" ? (
          isSelf ? (
            <DropdownMenuItem disabled icon={<PowerOff aria-hidden="true" className="size-4" />}>
              Deactivate — not available for you
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              icon={<PowerOff aria-hidden="true" className="size-4" />}
              onSelect={() => onDeactivate(user, triggerRef.current)}
              variant="destructive"
            >
              Deactivate
            </DropdownMenuItem>
          )
        ) : null}

        {user.status === "inactive" ? (
          <DropdownMenuItem
            icon={<RotateCcw aria-hidden="true" className="size-4" />}
            onSelect={() => onReactivate(user, triggerRef.current)}
          >
            Reactivate
          </DropdownMenuItem>
        ) : null}

        {user.status === "invited" ? (
          <DropdownMenuItem
            disabled={resendSeconds > 0 || disabled}
            icon={<Send aria-hidden="true" className="size-4" />}
            onSelect={() => onResend(user)}
          >
            {resendSeconds > 0 ? `Resend invite (${resendSeconds}s)` : "Resend invite"}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function YouBadge() {
  return <Badge tone="sage">You</Badge>;
}

export interface UsersTableProps {
  users: ManagedUser[];
  actorId: string;
  resendSecondsFor: (user: ManagedUser) => number;
  actionsDisabled?: boolean;
  onRoleChange: (user: ManagedUser, trigger: HTMLButtonElement | null) => void;
  onDeactivate: (user: ManagedUser, trigger: HTMLButtonElement | null) => void;
  onReactivate: (user: ManagedUser, trigger: HTMLButtonElement | null) => void;
  onResend: (user: ManagedUser) => void;
}

export function UsersTable({
  users,
  actorId,
  resendSecondsFor,
  actionsDisabled = false,
  onRoleChange,
  onDeactivate,
  onReactivate,
  onResend,
}: UsersTableProps) {
  function actionsFor(user: ManagedUser) {
    return {
      isSelf: user.id === actorId,
      resendSeconds: resendSecondsFor(user),
      disabled: actionsDisabled,
      onRoleChange,
      onDeactivate,
      onReactivate,
      onResend,
    };
  }

  return (
    <>
      <div className="hidden min-w-0 md:block" data-testid="users-table-view">
        <Table caption="Users">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead className="w-16 text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-body-strong break-words text-ink">{user.full_name}</span>
                    {user.id === actorId ? <YouBadge /> : null}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="block max-w-[15rem] truncate text-small text-ink-muted">
                    {user.email}
                  </span>
                </TableCell>
                <TableCell>
                  <RoleBadge role={user.role} />
                </TableCell>
                <TableCell>
                  <StatusDetail resendSeconds={resendSecondsFor(user)} user={user} />
                </TableCell>
                <TableCell>
                  <LastSeen user={user} />
                </TableCell>
                <TableCell className="text-right">
                  <UserRowActions user={user} {...actionsFor(user)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul
        aria-label="Users"
        className="flex min-w-0 flex-col gap-3 md:hidden"
        data-testid="users-card-view"
      >
        {users.map((user) => (
          <li key={user.id}>
            <Card className={user.status === "inactive" ? "bg-bg-subtle/40 p-4" : "p-4"}>
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-body-strong break-words text-ink">{user.full_name}</span>
                    {user.id === actorId ? <YouBadge /> : null}
                  </span>
                  <p className="text-small break-all text-ink-muted">{user.email}</p>
                </div>
                <UserRowActions user={user} {...actionsFor(user)} />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <RoleBadge role={user.role} />
                <StatusDetail resendSeconds={resendSecondsFor(user)} user={user} />
              </div>

              <p className="mt-3 flex items-baseline gap-1.5 text-small text-ink-muted">
                <span>Last seen</span>
                <LastSeen user={user} />
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
