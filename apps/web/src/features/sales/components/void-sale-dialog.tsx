"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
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
import { formatPaise } from "@/lib/format";
import { isApiErrorCode, messageForError, requestIdForError } from "../errors";
import { useVoidSale } from "../hooks";
import { MAX_VOID_REASON_LENGTH, saleUnits, validateVoidReason } from "../sale-detail";
import type { SaleDetail } from "../types";

export interface VoidSaleDialogProps {
  sale: SaleDetail;
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onVoided: (sale: SaleDetail) => void;
  /** A concurrent void won the race; refresh and tell the user once. */
  onAlreadyVoid: () => void;
}

/**
 * Owner-only void confirmation (08-screens/07 §6, 09-business-rules §5.7).
 * Nothing closes on a network/archived error; the reason stays typed so the
 * Owner can retry.
 */
export function VoidSaleDialog({
  sale,
  returnFocus,
  onClose,
  onVoided,
  onAlreadyVoid,
}: VoidSaleDialogProps) {
  const { api } = useAuth();
  const router = useRouter();
  const mutation = useVoidSale(api, sale.id);
  const reasonId = useId();
  const hintId = `${reasonId}-hint`;
  const errorId = `${reasonId}-error`;

  const [reason, setReason] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);

  const units = saleUnits(sale);
  const trimmedReason = reason.trim();
  const invalidReason = validateVoidReason(reason);
  const showValidation = trimmedReason.length > 0 && invalidReason !== null;
  const describedBy = showValidation ? errorId : hintId;

  function handleOpenChange(open: boolean) {
    if (!open && !mutation.isPending) {
      onClose();
    }
  }

  async function handleConfirm() {
    setErrorMessage(null);
    setRequestId(null);
    setArchived(false);

    if (invalidReason !== null) {
      return;
    }

    try {
      const voided = await mutation.mutateAsync(trimmedReason);
      onVoided(voided);
    } catch (error) {
      if (isApiErrorCode(error, "SALE_ALREADY_VOID")) {
        onAlreadyVoid();
        return;
      }

      if (error instanceof ApiError && error.status === 403) {
        router.push("/unauthorized");
        return;
      }

      setArchived(isApiErrorCode(error, "PRODUCT_ARCHIVED"));
      setErrorMessage(
        isApiErrorCode(error, "PRODUCT_ARCHIVED")
          ? "This sale contains archived products. Restore the product, void the sale, then adjust and archive it again."
          : messageForError(error, "Couldn't void this sale. Try again."),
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
          <DialogTitle>Void sale {sale.sale_code}?</DialogTitle>
          <DialogDescription>
            This restores {units} {units === 1 ? "unit" : "units"} to stock and excludes{" "}
            {formatPaise(sale.total_paise)} from revenue, profit and units sold. The sale stays
            visible for audit and cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label className="text-small font-semibold text-ink-muted" htmlFor={reasonId}>
                Reason <span className="font-normal">(required)</span>
              </label>
              <span className="text-helper text-ink-muted tabular-nums">
                {reason.length} / {MAX_VOID_REASON_LENGTH}
              </span>
            </div>
            <textarea
              aria-describedby={describedBy}
              aria-invalid={showValidation || undefined}
              autoFocus
              className="min-h-24 w-full rounded-md border border-border bg-surface-sunken px-3 py-2.5 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] ease-[var(--ease-out)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:border-border disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none aria-invalid:border-terracotta-600"
              disabled={mutation.isPending}
              id={reasonId}
              maxLength={MAX_VOID_REASON_LENGTH}
              onChange={(event) => {
                setReason(event.target.value);
                setErrorMessage(null);
                setArchived(false);
              }}
              placeholder="For example: Wrong quantity entered"
              rows={3}
              value={reason}
            />
            {showValidation ? (
              <p className="text-helper text-terracotta-600" id={errorId} role="alert">
                {invalidReason}
              </p>
            ) : (
              <p className="text-helper text-ink-muted" id={hintId}>
                3–300 characters. The reason is stored with the void record.
              </p>
            )}
          </div>

          {errorMessage ? (
            <div
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              <p>{errorMessage}</p>
              {archived ? (
                <p className="mt-1 text-helper">
                  Open the product from the sale items, restore it, then try the void again.
                </p>
              ) : null}
              {requestId ? <p className="mt-1 text-helper">Request ID: {requestId}</p> : null}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button disabled={mutation.isPending} onClick={onClose} variant="secondary">
            Cancel
          </Button>
          <Button
            disabled={invalidReason !== null || mutation.isPending}
            loading={mutation.isPending}
            onClick={() => void handleConfirm()}
            variant="danger"
          >
            Void sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
