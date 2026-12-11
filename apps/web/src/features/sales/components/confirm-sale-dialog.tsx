"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatPaise } from "@/lib/format";
import type { CartTotals } from "../entry";

export interface ConfirmSaleDialogProps {
  open: boolean;
  submitting: boolean;
  totals: CartTotals;
  paymentName: string;
  dateLabel: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

/** Conditional confirmation (08-screens/06-sale-entry.md §6). */
export function ConfirmSaleDialog({
  open,
  submitting,
  totals,
  paymentName,
  dateLabel,
  onOpenChange,
  onConfirm,
}: ConfirmSaleDialogProps) {
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!submitting) {
          onOpenChange(next);
        }
      }}
      open={open}
    >
      <DialogContent showClose={!submitting}>
        <DialogHeader>
          <DialogTitle>Record this sale?</DialogTitle>
          <DialogDescription>
            {totals.items} {totals.items === 1 ? "item" : "items"} · {totals.units}{" "}
            {totals.units === 1 ? "unit" : "units"} · {formatPaise(totals.totalPaise)}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-1 text-small text-ink">
          <p>
            Payment: <span className="font-semibold">{paymentName || "Not selected"}</span> · Date:{" "}
            <span className="font-semibold">{dateLabel}</span>
          </p>
          {totals.overrideCount > 0 ? (
            <p>
              Includes {totals.overrideCount} price{" "}
              {totals.overrideCount === 1 ? "override" : "overrides"}.
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button disabled={submitting} onClick={() => onOpenChange(false)} variant="secondary">
            Go back
          </Button>
          <Button loading={submitting} onClick={onConfirm}>
            {submitting ? "Recording…" : "Record sale"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
