/**
 * Pure helpers for the sale detail screen (08-screens/07 §2–6).
 * Money stays in integer paise; the UI formats at the edge.
 */

import type { SaleDetail } from "./types";

export const MIN_VOID_REASON_LENGTH = 3;
export const MAX_VOID_REASON_LENGTH = 300;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed route id is treated as not found, not as a server error. */
export function isSaleId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Total units across the line items (quantity, not line count). */
export function saleUnits(sale: Pick<SaleDetail, "items">): number {
  return sale.items.reduce((sum, item) => sum + item.quantity, 0);
}

/**
 * The API returns `gross_margin_pct` on `GET /sales/{id}` but not on the void
 * response, so compute a fallback for the in-place update.
 */
export function saleMarginPercent(sale: SaleDetail): number | null {
  if (typeof sale.gross_margin_pct === "number") {
    return sale.gross_margin_pct;
  }

  if (typeof sale.gross_profit_paise !== "number" || sale.total_paise <= 0) {
    return null;
  }

  return Math.round((sale.gross_profit_paise / sale.total_paise) * 10_000) / 100;
}

export function formatMarginPercentValue(margin: number | null): string {
  if (margin === null || !Number.isFinite(margin)) {
    return "—";
  }

  return `${margin.toFixed(1)}%`;
}

/** Empty when valid; mirrors the server's trimmed 3–300 character rule. */
export function validateVoidReason(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed.length < MIN_VOID_REASON_LENGTH) {
    return "Add a reason of at least 3 characters.";
  }

  if (trimmed.length > MAX_VOID_REASON_LENGTH) {
    return "Add a reason of 300 characters or fewer.";
  }

  return null;
}

/** Fill the margin after a void response, which uses the plain Sale shape. */
export function withSaleMargin(sale: SaleDetail): SaleDetail {
  return {
    ...sale,
    gross_margin_pct: saleMarginPercent(sale),
  };
}

export function saleItemsLabel(sale: Pick<SaleDetail, "items">): string {
  const items = sale.items.length;
  const units = saleUnits(sale);

  return `${items} ${items === 1 ? "item" : "items"} · ${units} ${units === 1 ? "unit" : "units"}`;
}
