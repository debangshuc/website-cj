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
import { RadioGroup } from "@/components/ui/radio-group";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/features/auth/use-auth";
import { formatCount } from "@/lib/format";
import { messageForError, requestIdForError } from "../errors";
import { useAdjustProductStock } from "../hooks";
import { adjustmentReasonLabel, parseStockQuantity } from "../stock";
import type { AdjustmentReason, Product } from "../types";
import { TextareaField } from "./textarea-field";

const NOTE_MAX = 300;
const REASON_OPTIONS = [
  "damage",
  "count_correction",
  "customer_return",
  "sample",
  "other",
] as const satisfies readonly AdjustmentReason[];

type Direction = "decrease" | "increase";

interface AdjustErrors {
  quantity?: string;
  reason?: string;
  note?: string;
}

export interface AdjustStockDialogProps {
  product: Product;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onAdjusted: (message: string) => void;
}

/**
 * Adjustment modal (08-screens/04-product-detail-and-forms.md §4). Owner and
 * Staff can correct stock; the purchase price never changes and the resulting
 * balance cannot go below zero.
 */
export function AdjustStockDialog({
  product,
  returnFocus,
  onClose,
  onAdjusted,
}: AdjustStockDialogProps) {
  const { api } = useAuth();
  const mutation = useAdjustProductStock(api);
  const [direction, setDirection] = useState<Direction>("decrease");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<AdjustmentReason | "">("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<AdjustErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const parsedQuantity = parseStockQuantity(quantity);
  const delta =
    parsedQuantity === null ? null : direction === "decrease" ? -parsedQuantity : parsedQuantity;
  const newStock = delta === null ? null : product.stock_quantity + delta;
  const wouldBeNegative = newStock !== null && newStock < 0;
  const previewId = "adjust-preview";

  function clearFieldError(key: keyof AdjustErrors) {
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

  function validate(): AdjustErrors {
    const next: AdjustErrors = {};

    if (!quantity.trim()) {
      next.quantity = "Enter the quantity to adjust.";
    } else if (parsedQuantity === null) {
      next.quantity = "Enter a whole number from 1 to 100,000.";
    } else if (wouldBeNegative) {
      next.quantity = "This would take stock below zero. Reduce the quantity.";
    }

    if (!reason) {
      next.reason = "Choose a reason.";
    }

    if (reason === "other" && !note.trim()) {
      next.note = "Add a note for this adjustment.";
    } else if (note.trim().length > NOTE_MAX) {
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
          quantity_delta: delta as number,
          reason: reason as AdjustmentReason,
          note: note.trim() ? note.trim() : null,
        },
      });
      onAdjusted("Stock adjusted");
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
          <DialogTitle>Adjust stock</DialogTitle>
          <DialogDescription>
            {product.name} · Current stock: {formatCount(product.stock_quantity)}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          <RadioGroup
            label="Direction"
            onValueChange={(value) => {
              setDirection(value as Direction);
              clearFieldError("quantity");
            }}
            options={[
              { value: "decrease", label: "Decrease" },
              { value: "increase", label: "Increase" },
            ]}
            orientation="horizontal"
            value={direction}
          />

          <Input
            aria-describedby={previewId}
            autoFocus
            disabled={mutation.isPending}
            error={errors.quantity}
            id="adjust-quantity"
            inputMode="numeric"
            label="Quantity"
            onChange={(event) => {
              setQuantity(event.target.value);
              clearFieldError("quantity");
            }}
            required
            value={quantity}
          />

          <Select
            error={errors.reason}
            items={REASON_OPTIONS.map((value) => ({
              label: adjustmentReasonLabel(value),
              value,
            }))}
            label="Reason"
            onValueChange={(value) => {
              setReason(value as AdjustmentReason);
              clearFieldError("reason");
              if (value !== "other") {
                clearFieldError("note");
              }
            }}
            placeholder="Choose a reason"
            required
            value={reason}
          />

          <TextareaField
            disabled={mutation.isPending}
            error={errors.note}
            hint={
              reason === "other"
                ? "Required when the reason is Other."
                : "Optional unless the reason is Other."
            }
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
            className={
              wouldBeNegative
                ? "rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
                : "rounded-md border border-border bg-bg-subtle p-3 text-small text-ink"
            }
            id={previewId}
            role={wouldBeNegative ? "alert" : undefined}
          >
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className={wouldBeNegative ? undefined : "text-ink-muted"}>New stock</span>
              <span className="text-body-strong tabular-nums">
                {newStock !== null ? formatCount(newStock) : "—"}
              </span>
            </p>
            {wouldBeNegative ? (
              <p className="mt-1">Stock cannot go below zero. Reduce the quantity.</p>
            ) : null}
          </div>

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
          <Button
            disabled={wouldBeNegative}
            loading={mutation.isPending}
            onClick={() => void handleSubmit()}
          >
            Adjust stock
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
