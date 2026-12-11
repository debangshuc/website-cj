"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { fieldErrorsFromError, requestIdForError } from "../errors";
import { useInviteUser } from "../users-hooks";
import {
  USER_EMAIL_MAX,
  USER_EXISTS_MESSAGE,
  USER_NAME_MAX,
  ROLE_LABELS,
  validateUserEmail,
  validateUserName,
  type ManagedUser,
  type ManagedUserRole,
} from "../users";

const ROLE_ITEMS = [
  { value: "staff", label: ROLE_LABELS.staff },
  { value: "owner", label: ROLE_LABELS.owner },
];

export interface InviteUserDialogProps {
  users: ManagedUser[];
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onInvited: (message: string) => void;
}

export function InviteUserDialog({
  users,
  returnFocus,
  onClose,
  onInvited,
}: InviteUserDialogProps) {
  const { api } = useAuth();
  const mutation = useInviteUser(api);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ManagedUserRole>("staff");
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  function resetMessages() {
    setFormError(null);
    setRequestId(null);
  }

  function handleOpenChange(open: boolean) {
    if (!open && !mutation.isPending) {
      onClose();
    }
  }

  function duplicateEmail(value: string): boolean {
    const normalized = value.trim().toLowerCase();
    return users.some((user) => user.email.toLowerCase() === normalized);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetMessages();

    const nextNameError = validateUserName(fullName);
    let nextEmailError = validateUserEmail(email);

    if (!nextEmailError && duplicateEmail(email)) {
      nextEmailError = USER_EXISTS_MESSAGE;
    }

    setNameError(nextNameError);
    setEmailError(nextEmailError);

    if (nextNameError || nextEmailError) {
      return;
    }

    try {
      await mutation.mutateAsync({
        email: email.trim().toLowerCase(),
        full_name: fullName.trim(),
        role,
      });
      onInvited("Invite sent");
    } catch (error) {
      const fieldErrors = fieldErrorsFromError(error);
      const serverNameError = fieldErrors.full_name;
      const serverEmailError = fieldErrors.email;

      if (error instanceof ApiError && error.code === "USER_EXISTS") {
        setEmailError(USER_EXISTS_MESSAGE);
        return;
      }

      if (serverNameError || serverEmailError) {
        setNameError(serverNameError ?? null);
        setEmailError(serverEmailError ?? null);
        return;
      }

      setFormError(
        error instanceof Error && error.message
          ? error.message
          : "We couldn't send the invite. Try again.",
      );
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
        size="form"
      >
        <DialogHeader>
          <DialogTitle>Invite user</DialogTitle>
          <DialogDescription>
            They will receive an email to set a password. Public signup is disabled, and you never
            set or see another person&apos;s password.
          </DialogDescription>
        </DialogHeader>

        <form className="mt-5 flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
          {formError ? (
            <div
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              <p>{formError}</p>
              {requestId ? <p className="mt-1 text-helper">Request ID: {requestId}</p> : null}
            </div>
          ) : null}

          <Input
            autoFocus
            disabled={mutation.isPending}
            error={nameError ?? undefined}
            hint="2–120 characters."
            id="invite-user-name"
            label="Full name"
            maxLength={USER_NAME_MAX}
            onChange={(event) => {
              setFullName(event.target.value);
              setNameError(null);
              resetMessages();
            }}
            required
            value={fullName}
          />

          <Input
            disabled={mutation.isPending}
            error={emailError ?? undefined}
            hint="The address the invitation is sent to."
            id="invite-user-email"
            label="Email"
            maxLength={USER_EMAIL_MAX}
            onChange={(event) => {
              setEmail(event.target.value);
              setEmailError(null);
              resetMessages();
            }}
            required
            type="email"
            value={email}
          />

          <Select
            disabled={mutation.isPending}
            items={ROLE_ITEMS}
            label="Role"
            onValueChange={(value) => setRole(value as ManagedUserRole)}
            required
            value={role}
          />

          <p className="text-helper text-ink-muted">
            Staff can record sales and adjust stock. Owners can also see financials, exports and
            settings.
          </p>

          <DialogFooter>
            <Button
              disabled={mutation.isPending}
              onClick={onClose}
              type="button"
              variant="secondary"
            >
              Cancel
            </Button>
            <Button loading={mutation.isPending} type="submit">
              Send invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
