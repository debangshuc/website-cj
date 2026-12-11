"use client";

import { useState } from "react";
import Link from "next/link";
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
import { ApiError } from "@/lib/api";
import { messageForError, productCountFromError, requestIdForError } from "../errors";
import { useDeactivateCategory } from "../hooks";
import type { Category } from "../types";

export interface DeactivateCategoryDialogProps {
  category: Category;
  /** Element focused before the dialog opened; focused again on close. */
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onDeactivated: (message: string) => void;
}

export function DeactivateCategoryDialog({
  category,
  returnFocus,
  onClose,
  onDeactivated,
}: DeactivateCategoryDialogProps) {
  const { api } = useAuth();
  const mutation = useDeactivateCategory(api);
  const [conflictCount, setConflictCount] = useState<number | null>(
    category.product_count > 0 ? category.product_count : null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const blocked = conflictCount !== null;

  function handleOpenChange(open: boolean) {
    if (!open && !mutation.isPending) {
      onClose();
    }
  }

  async function handleConfirm() {
    setErrorMessage(null);
    setRequestId(null);

    try {
      await mutation.mutateAsync(category.id);
      onDeactivated("Category deactivated");
    } catch (error) {
      const serverCount = productCountFromError(error);

      if (serverCount !== null) {
        setConflictCount(serverCount);
      }

      setErrorMessage(
        error instanceof ApiError && error.code === "CATEGORY_IN_USE"
          ? null
          : messageForError(error),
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
      >
        <DialogHeader>
          <DialogTitle>Deactivate {category.name}?</DialogTitle>
          <DialogDescription>
            Products keep their category, but it will no longer appear in product forms or filters.
            You can reactivate it later.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-3">
          {blocked ? (
            <div
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              <p>
                This category has {conflictCount} active{" "}
                {conflictCount === 1 ? "product" : "products"}. Move them to another category first.
              </p>
              <Link
                className="mt-2 inline-block font-semibold underline-offset-4 hover:underline"
                href={`/inventory?category=${encodeURIComponent(category.id)}`}
              >
                View products
              </Link>
            </div>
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
            disabled={blocked}
            loading={mutation.isPending}
            onClick={() => void handleConfirm()}
            variant="danger"
          >
            Deactivate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
