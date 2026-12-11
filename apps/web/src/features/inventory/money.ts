/**
 * Rupee/paise helpers for the product form (09-business-rules.md §1, §3.3).
 *
 * Parsing is string-based: multiplying a float by 100 turns `399.35` into
 * `39934.999…`. Everything here works on the digits the user typed and never
 * depends on binary floating point.
 */

export const MAX_UNIT_PRICE_PAISE = 100_000_000;
export const MAX_UNIT_PRICE_RUPEES_LABEL = "₹10,00,000";

export interface ParsedPrice {
  /** Null when the input is empty or invalid. */
  paise: number | null;
  error: string | null;
}

const PRICE_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Accepts `399`, `399.5`, `399.50`, `1,299.00` and a leading `₹`. Rejects
 * negatives, more than two decimals, letters and amounts above the unit cap.
 */
export function parseRupeesToPaise(input: string): ParsedPrice {
  const cleaned = input.trim().replace(/^₹\s*/u, "").replace(/,/g, "").replace(/\s+/g, "");

  if (cleaned.length === 0) {
    return { paise: null, error: "Enter a price." };
  }

  if (cleaned.startsWith("-")) {
    return { paise: null, error: "Price cannot be negative." };
  }

  if (cleaned.includes(".") && /\.\d{3,}$/.test(cleaned)) {
    return { paise: null, error: "Use at most two decimal places." };
  }

  const match = PRICE_PATTERN.exec(cleaned);

  if (!match) {
    return { paise: null, error: "Enter a valid rupee amount, for example 399.00." };
  }

  const whole = Number(match[1]);
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const paise = whole * 100 + Number(fraction);

  if (!Number.isSafeInteger(paise)) {
    return { paise: null, error: "Enter a smaller amount." };
  }

  if (paise > MAX_UNIT_PRICE_PAISE) {
    return { paise: null, error: `Price cannot be more than ${MAX_UNIT_PRICE_RUPEES_LABEL}.` };
  }

  return { paise, error: null };
}

/** `39950` → `399.50`; used to seed the rupee input and normalise on blur. */
export function formatPaiseInput(paise: number): string {
  if (!Number.isFinite(paise)) {
    return "";
  }

  const safe = Math.max(0, Math.round(paise));
  const whole = Math.floor(safe / 100);
  const fraction = String(safe % 100).padStart(2, "0");

  return `${whole}.${fraction}`;
}

/**
 * `(selling - purchase) / selling * 100`, one decimal, or `null` when the
 * selling price is zero. Matches 09-business-rules.md §3.3.
 */
export function marginPercent(purchasePaise: number, sellingPaise: number): number | null {
  if (sellingPaise <= 0) {
    return null;
  }

  return ((sellingPaise - purchasePaise) / sellingPaise) * 100;
}

export function formatMarginPercent(purchasePaise: number, sellingPaise: number): string {
  const margin = marginPercent(purchasePaise, sellingPaise);

  if (margin === null) {
    return "—";
  }

  return `${margin.toFixed(1)}%`;
}

/** Inline, non-blocking warning when the selling price is below cost. */
export function belowCostWarning(
  purchasePaise: number | null,
  sellingPaise: number | null,
): string | null {
  if (purchasePaise === null || sellingPaise === null || sellingPaise >= purchasePaise) {
    return null;
  }

  return "Selling price is below purchase price. You will lose money on each sale.";
}
