import type { BadgeTone } from "@/components/ui/badge";
import type { Product, StockStatus } from "./types";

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
