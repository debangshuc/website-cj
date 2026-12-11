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

export interface DiscardSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
}

/** Unsaved guard (08-screens/06-sale-entry.md §8). Keeps the cart on "Keep editing". */
export function DiscardSaleDialog({ open, onOpenChange, onDiscard }: DiscardSaleDialogProps) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard this sale?</DialogTitle>
          <DialogDescription>
            Your cart will be lost. There is no saved draft in this version.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} variant="secondary">
            Keep editing
          </Button>
          <Button onClick={onDiscard} variant="danger">
            Discard sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
