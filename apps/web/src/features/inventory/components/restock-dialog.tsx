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
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/use-auth";
import { formatCount, formatPaise } from "@/lib/format";
import { messageForError, requestIdForError } from "../errors";
import { useStockInProduct } from "../hooks";
import { formatPaiseInput, parseRupeesToPaise } from "../money";
import { parseStockQuantity } from "../stock";
import type { Product } from "../types";
import { TextareaField } from "./textarea-field";

const NOTE_MAX = 300;

interface RestockErrors {
  quantity?: string;
  unitCost?: string;
  note?: string;
}

export interface RestockDialogProps {
  product: Product;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onRestocked: (message: string) => void;
}

/**
 * Restock modal (08-screens/04-product-detail-and-forms.md §3). The purchase
 * price is overwritten with the latest unit cost; historical sale snapshots
 * stay untouched. Only the Owner can reach this dialog.
 */
export function RestockDialog({ product, returnFocus, onClose, onRestocked }: RestockDialogProps) {
  const { api } = useAuth();
  const mutation = useStockInProduct(api);
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState(() =>
    product.purchase_price_paise !== undefined
      ? formatPaiseInput(product.purchase_price_paise)
      : "",
  );
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<RestockErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const parsedQuantity = parseStockQuantity(quantity);
  const parsedCost = parseRupeesToPaise(unitCost);
  const newStock = parsedQuantity !== null ? product.stock_quantity + parsedQuantity : null;
  const previewId = "restock-preview";

  function clearFieldError(key: keyof RestockErrors) {
    setErrors((current) => {
      if (!(key in current)) {
        return current;
      }

      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
    setRequestId(null);
  }

  function validate(): RestockErrors {
    const next: RestockErrors = {};

    if (!quantity.trim()) {
      next.quantity = "Enter the quantity received.";
    } else if (parsedQuantity === null) {
      next.quantity = "Enter a whole number from 1 to 100,000.";
    }

    if (!unitCost.trim()) {
      next.unitCost = "Enter the unit cost.";
    } else if (parsedCost.error) {
      next.unitCost = parsedCost.error;
    } else if (parsedCost.paise === null) {
      next.unitCost = "Enter the unit cost.";
    }

    if (note.trim().length > NOTE_MAX) {
      next.note = "Keep the note to 300 characters or fewer.";
    }

    return next;
  }

  function handleOpenChange(open: boolean) {
    if (!open && !mutation.isPending) {
      onClose();
    }
  }

  async function handleSubmit() {
    const nextErrors = validate();

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError(null);
      setRequestId(null);
      return;
    }

    setErrors({});
    setFormError(null);
    setRequestId(null);

    try {
      await mutation.mutateAsync({
        id: product.id,
        input: {
          quantity: parsedQuantity as number,
          unit_cost_paise: parsedCost.paise as number,
          note: note.trim() ? note.trim() : null,
        },
      });
      onRestocked("Stock updated");
    } catch (error) {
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
          <DialogTitle>Restock {product.name}</DialogTitle>
          <DialogDescription>
            Current stock: {formatCount(product.stock_quantity)}
            {product.purchase_price_paise !== undefined
              ? ` · Current cost: ${formatPaise(product.purchase_price_paise)}`
              : null}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          <Input
            aria-describedby={previewId}
            autoFocus
            disabled={mutation.isPending}
            error={errors.quantity}
            id="restock-quantity"
            inputMode="numeric"
            label="Quantity received"
            onChange={(event) => {
              setQuantity(event.target.value);
              clearFieldError("quantity");
            }}
            required
            value={quantity}
          />

          <Input
            aria-describedby={previewId}
            disabled={mutation.isPending}
            error={errors.unitCost}
            id="restock-cost"
            inputMode="decimal"
            label="Unit cost (INR)"
            onChange={(event) => {
              setUnitCost(event.target.value);
              clearFieldError("unitCost");
            }}
            prefix="₹"
            required
            value={unitCost}
          />

          <TextareaField
            disabled={mutation.isPending}
            error={errors.note}
            hint="Optional, up to 300 characters."
            label="Note"
            maxLength={NOTE_MAX}
            onChange={(value) => {
              setNote(value);
              clearFieldError("note");
            }}
            rows={2}
            value={note}
          />

          <div
            aria-live="polite"
            className="rounded-md border border-border bg-bg-subtle p-3 text-small text-ink"
            id={previewId}
          >
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-ink-muted">New stock</span>
              <span className="text-body-strong tabular-nums">
                {newStock !== null ? formatCount(newStock) : "—"}
              </span>
            </p>
            <p className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-ink-muted">New purchase price</span>
              <span className="text-body-strong tabular-nums">
                {parsedCost.paise !== null ? formatPaise(parsedCost.paise) : "—"}
              </span>
            </p>
          </div>

          <p className="text-helper text-ink-muted">
            This becomes the latest cost for future sales. Historical sale costs are unchanged.
          </p>

          {formError ? (
            <p className="text-small text-terracotta-600" role="alert">
              {formError}
              {requestId ? (
                <span className="block text-helper">Request ID: {requestId}</span>
              ) : null}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button disabled={mutation.isPending} onClick={onClose} variant="secondary">
            Cancel
          </Button>
          <Button loading={mutation.isPending} onClick={() => void handleSubmit()}>
            Restock
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
