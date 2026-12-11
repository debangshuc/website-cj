"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/use-auth";
import { requestIdForError } from "../errors";
import { useUpdateUser } from "../users-hooks";
import {
  LAST_OWNER_MESSAGE,
  ROLE_LABELS,
  SELF_ROLE_MESSAGE,
  userActionErrorMessage,
  type ManagedUser,
} from "../users";

export interface ChangeUserRoleDialogProps {
  user: ManagedUser;
  actorId: string;
  activeOwners: number;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onChanged: (message: string) => void;
}

export function ChangeUserRoleDialog({
  user,
  actorId,
  activeOwners,
  returnFocus,
  onClose,
  onChanged,
}: ChangeUserRoleDialogProps) {
  const { api } = useAuth();
  const mutation = useUpdateUser(api);
  const nextRole = user.role === "owner" ? "staff" : "owner";
  const isSelf = user.id === actorId;
  const removesLastOwner =
    user.role === "owner" && user.status === "active" && nextRole === "staff" && activeOwners <= 1;
  const blockedMessage = isSelf ? SELF_ROLE_MESSAGE : removesLastOwner ? LAST_OWNER_MESSAGE : null;

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  function handleOpenChange(open: boolean) {
    if (!open && !mutation.isPending) {
      onClose();
    }
  }

  async function handleConfirm() {
    setErrorMessage(null);
    setRequestId(null);

    if (blockedMessage) {
      setErrorMessage(blockedMessage);
      return;
    }

    try {
      await mutation.mutateAsync({ id: user.id, input: { role: nextRole } });
      onChanged(
        nextRole === "owner"
          ? `${user.full_name} is now an Owner`
          : `${user.full_name} is now Staff`,
      );
    } catch (error) {
      setErrorMessage(userActionErrorMessage(error));
      setRequestId(requestIdForError(error));
    }
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open>
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (returnFocus) {
            event.preventDefault();
            returnFocus.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {nextRole === "owner"
              ? `Make ${user.full_name} an Owner?`
              : `Change ${user.full_name} to Staff?`}
          </DialogTitle>
          <DialogDescription>
            {nextRole === "owner"
              ? "Owners can see financials, manage the catalogue, void sales, export data and change settings and users. The new role applies to their next request."
              : "Staff can record sales and adjust stock, but they cannot see cost, profit, reports, exports or settings. The new role applies to their next request."}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-3">
          <p className="text-small text-ink-muted">
            {ROLE_LABELS[user.role]} → <strong className="text-ink">{ROLE_LABELS[nextRole]}</strong>
          </p>

          {blockedMessage ? (
            <p className="text-small text-terracotta-600" role="alert">
              {blockedMessage}
            </p>
          ) : null}

          {errorMessage ? (
            <p className="text-small text-terracotta-600" role="alert">
              {errorMessage}
              {requestId ? (
                <span className="block text-helper">Request ID: {requestId}</span>
              ) : null}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button autoFocus disabled={mutation.isPending} onClick={onClose} variant="secondary">
            Cancel
          </Button>
          <Button
            disabled={blockedMessage !== null}
            loading={mutation.isPending}
            onClick={() => void handleConfirm()}
          >
            {nextRole === "owner" ? "Make owner" : "Make staff"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
