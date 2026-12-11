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
import { useArchiveProduct } from "../hooks";
import type { Product } from "../types";

export interface ArchiveProductDialogProps {
  product: Product;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onArchived: (message: string) => void;
  /** Refetch the detail and close when another user changed the product. */
  onReload: () => void;
  /** Switch from the blocked archive dialog to the adjustment dialog. */
  onAdjustStock: () => void;
}

/**
 * Archive confirmation (08-screens/04-product-detail-and-forms.md §5). The
 * zero-stock rule is explained before the request and again if the server wins
 * a race with another adjustment.
 */
export function ArchiveProductDialog({
  product,
  returnFocus,
  onClose,
  onArchived,
  onReload,
  onAdjustStock,
}: ArchiveProductDialogProps) {
  const { api } = useAuth();
  const mutation = useArchiveProduct(api);
  const stock = product.stock_quantity;
  const [serverBlocked, setServerBlocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const blocked = stock > 0 || serverBlocked;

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
      onArchived("Product archived");
    } catch (error) {
      if (isApiErrorCode(error, "PRODUCT_HAS_STOCK")) {
        setServerBlocked(true);
        setErrorMessage(null);
        return;
      }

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
          <DialogTitle>Archive {product.name}?</DialogTitle>
          <DialogDescription>
            The product will disappear from inventory and new sales. Its sales history and stock
            movements will be kept.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-3">
          {blocked ? (
            <div
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              <p>
                {serverBlocked
                  ? "This product still has stock, so it can't be archived. Adjust stock to zero first."
                  : `Stock is ${stock} ${stock === 1 ? "unit" : "units"}, so this product can't be archived. Adjust stock to zero first.`}
              </p>
              <Button className="mt-2" onClick={onAdjustStock} size="sm" variant="secondary">
                Adjust stock
              </Button>
            </div>
          ) : (
            <p className="rounded-md border border-border bg-bg-subtle p-3 text-small text-ink-muted">
              Stock is zero, so no inventory value is affected.
            </p>
          )}

          {conflict ? (
            <div
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              <p>{errorMessage}</p>
              <Button className="mt-2" onClick={onReload} size="sm" variant="secondary">
                Reload latest
              </Button>
            </div>
          ) : errorMessage ? (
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
            Archive product
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
