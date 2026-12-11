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
import { isApiErrorCode, messageForError, requestIdForError } from "../errors";
import { useRestoreProduct } from "../hooks";
import type { Product } from "../types";

export interface RestoreProductDialogProps {
  product: Product;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onRestored: (message: string) => void;
  /** Refetch the detail and close when another user changed the product. */
  onReload: () => void;
}

export function RestoreProductDialog({
  product,
  returnFocus,
  onClose,
  onRestored,
  onReload,
}: RestoreProductDialogProps) {
  const { api } = useAuth();
  const mutation = useRestoreProduct(api);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  function handleOpenChange(open: boolean) {
    if (!open && !mutation.isPending) {
      onClose();
    }
  }

  async function handleConfirm() {
    setErrorMessage(null);
    setRequestId(null);
    setConflict(false);

    try {
      await mutation.mutateAsync(product.id);
      onRestored("Product restored");
    } catch (error) {
      if (isApiErrorCode(error, "PRODUCT_MODIFIED")) {
        setConflict(true);
      }

      setErrorMessage(messageForError(error));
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
          <DialogTitle>Restore {product.name}?</DialogTitle>
          <DialogDescription>
            It will appear in inventory and sale entry again. Stock does not change.
          </DialogDescription>
        </DialogHeader>

        {conflict ? (
          <div
            className="mt-4 rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
            role="alert"
          >
            <p>{errorMessage}</p>
            <Button className="mt-2" onClick={onReload} size="sm" variant="secondary">
              Reload latest
            </Button>
          </div>
        ) : errorMessage ? (
          <p className="mt-4 text-small text-terracotta-600" role="alert">
            {errorMessage}
            {requestId ? <span className="block text-helper">Request ID: {requestId}</span> : null}
          </p>
        ) : null}

        <DialogFooter>
          <Button autoFocus disabled={mutation.isPending} onClick={onClose} variant="secondary">
            Cancel
          </Button>
          <Button loading={mutation.isPending} onClick={() => void handleConfirm()}>
            Restore product
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
