import type { BadgeTone } from "@/components/ui/badge";
import type { AdjustmentReason, MovementType, Product, StockStatus } from "./types";

export const MAX_STOCK_QUANTITY = 100_000;

export interface StockStatusInfo {
  status: StockStatus;
  label: string;
  tone: BadgeTone;
}

const STATUS_INFO: Record<StockStatus, Omit<StockStatusInfo, "status">> = {
  in: { label: "In stock", tone: "sage" },
  low: { label: "Low stock", tone: "ochre" },
  out: { label: "Out of stock", tone: "terracotta" },
  archived: { label: "Archived", tone: "slate" },
};

/**
 * The badge derives from the product itself so a stale `stock_status` from the
 * server can never show "In stock" for zero units (08-screens/03-inventory.md §5).
 */
export function stockStatusInfo(product: Product): StockStatusInfo {
  if (!product.is_active) {
    return { status: "archived", ...STATUS_INFO.archived };
  }

  if (product.stock_quantity <= 0) {
    return { status: "out", ...STATUS_INFO.out };
  }

  if (product.stock_quantity <= product.low_stock_threshold) {
    return { status: "low", ...STATUS_INFO.low };
  }

  return { status: "in", ...STATUS_INFO.in };
}

/** "3 / 5" for low stock, otherwise the plain quantity. */
export function stockQuantityLabel(product: Product): string {
  const status = stockStatusInfo(product);

  if (status.status === "low") {
    return `${product.stock_quantity} / ${product.low_stock_threshold}`;
  }

  return String(product.stock_quantity);
}

export interface MovementTypeInfo {
  label: string;
  tone: BadgeTone;
  /** Void uses a sage outline rather than a filled badge. */
  outline?: boolean;
}

const MOVEMENT_TYPE_INFO: Record<MovementType, MovementTypeInfo> = {
  stock_in: { label: "Stock in", tone: "sage" },
  sale: { label: "Sale", tone: "slate" },
  void: { label: "Void", tone: "sage", outline: true },
  adjustment: { label: "Adjustment", tone: "ochre" },
};

export function movementTypeInfo(type: MovementType): MovementTypeInfo {
  return MOVEMENT_TYPE_INFO[type];
}

const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  damage: "Damage",
  count_correction: "Count correction",
  customer_return: "Customer return",
  sample: "Sample",
  other: "Other",
};

export function adjustmentReasonLabel(reason: AdjustmentReason): string {
  return ADJUSTMENT_REASON_LABELS[reason];
}

/** `+24`, `-2`; always rendered with tabular numerals by the table. */
export function formatStockDelta(delta: number): string {
  return `${delta > 0 ? "+" : ""}${delta}`;
}

/**
 * Whole-number input parsing shared by the restock and adjustment dialogs.
 * Returns null for empty, fractional, negative or out-of-range values so
 * callers can choose the message.
 */
export function parseStockQuantity(
  value: string,
  min = 1,
  max = MAX_STOCK_QUANTITY,
): number | null {
  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}
