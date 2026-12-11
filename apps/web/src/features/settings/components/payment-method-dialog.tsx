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
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { useCreatePaymentMethod, useUpdatePaymentMethod } from "../hooks";
import { DUPLICATE_PAYMENT_METHOD_MESSAGE, messageForError, requestIdForError } from "../errors";
import { PAYMENT_NAME_MAX, validatePaymentName } from "../validation";
import type { PaymentMethod } from "../types";

export interface PaymentMethodDialogProps {
  methods: PaymentMethod[];
  /** Present for rename; omitted for add. */
  method?: PaymentMethod;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function PaymentMethodDialog({
  methods,
  method,
  returnFocus,
  onClose,
  onSaved,
}: PaymentMethodDialogProps) {
  const { api } = useAuth();
  const createMutation = useCreatePaymentMethod(api);
  const updateMutation = useUpdatePaymentMethod(api);
  const pending = createMutation.isPending || updateMutation.isPending;
  const isEdit = Boolean(method);

  const [name, setName] = useState(method?.name ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  function handleOpenChange(open: boolean) {
    if (!open && !pending) {
      onClose();
    }
  }

  function resetMessages() {
    setFormError(null);
    setRequestId(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetMessages();

    const nextNameError = validatePaymentName(name, methods, method?.id);
    setNameError(nextNameError);

    if (nextNameError) {
      return;
    }

    try {
      if (method) {
        await updateMutation.mutateAsync({ id: method.id, input: { name: name.trim() } });
        onSaved("Payment method renamed");
      } else {
        await createMutation.mutateAsync({ name: name.trim() });
        onSaved("Payment method added");
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "DUPLICATE_PAYMENT_METHOD") {
        setNameError(error.message || DUPLICATE_PAYMENT_METHOD_MESSAGE);
        return;
      }

      setFormError(messageForError(error));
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
          <DialogTitle>{isEdit ? `Rename ${method?.name}` : "Add payment method"}</DialogTitle>
          <DialogDescription>
            Names are unique, case-insensitively. Historical sales keep the name they were recorded
            with.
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
            disabled={pending}
            error={nameError ?? undefined}
            hint="1–40 characters."
            id="payment-method-name"
            label="Name"
            maxLength={PAYMENT_NAME_MAX}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
              resetMessages();
            }}
            required
            value={name}
          />

          <DialogFooter>
            <Button disabled={pending} onClick={onClose} type="button" variant="secondary">
              Cancel
            </Button>
            <Button loading={pending} type="submit">
              {isEdit ? "Save name" : "Add method"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
