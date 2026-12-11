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
  SELF_DEACTIVATE_MESSAGE,
  userActionErrorMessage,
  type ManagedUser,
} from "../users";

export type UserStatusMode = "deactivate" | "reactivate";

export interface ChangeUserStatusDialogProps {
  user: ManagedUser;
  actorId: string;
  activeOwners: number;
  mode: UserStatusMode;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onChanged: (message: string) => void;
}

export function ChangeUserStatusDialog({
  user,
  actorId,
  activeOwners,
  mode,
  returnFocus,
  onClose,
  onChanged,
}: ChangeUserStatusDialogProps) {
  const { api } = useAuth();
  const mutation = useUpdateUser(api);
  const isDeactivate = mode === "deactivate";
  const isSelf = user.id === actorId;
  const removesLastOwner =
    isDeactivate && user.role === "owner" && user.status === "active" && activeOwners <= 1;
  const blockedMessage = isDeactivate
    ? isSelf
      ? SELF_DEACTIVATE_MESSAGE
      : removesLastOwner
        ? LAST_OWNER_MESSAGE
        : null
    : null;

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
      await mutation.mutateAsync({ id: user.id, input: { is_active: !isDeactivate } });
      onChanged(isDeactivate ? "User deactivated" : "User reactivated");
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
            {isDeactivate ? `Deactivate ${user.full_name}?` : `Reactivate ${user.full_name}?`}
          </DialogTitle>
          <DialogDescription>
            {isDeactivate
              ? "They will be signed out and cannot sign in until reactivated. Their sales and activity history will be kept."
              : `They will be able to sign in again as ${ROLE_LABELS[user.role]}. Their sales and activity history stays attributed to them.`}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-3">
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
            variant={isDeactivate ? "danger" : "primary"}
          >
            {isDeactivate ? "Deactivate" : "Reactivate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
