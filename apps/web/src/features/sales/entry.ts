/**
 * Pure cart, money and validation logic for `/sales/new`
 * (08-screens/06-sale-entry.md §4–8, 09-business-rules.md §1, §5, §11).
 *
 * Everything here is UI display logic only. The API recalculates totals from
 * its own snapshots and is authoritative; these numbers never leave the browser
 * except as the requested unit price and quantity.
 */
import type { SaleCreateInput, SaleEntryProduct } from "./types";

export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 100_000;
export const MAX_CUSTOMER_NAME = 120;
export const MAX_CUSTOMER_PHONE = 20;
export const MAX_NOTE = 500;
export const CONFIRMATION_TOTAL_PAISE = 1_000_000;
export const MAX_UNIT_PRICE_PAISE = 100_000_000;
export const MAX_UNIT_PRICE_RUPEES_LABEL = "₹10,00,000";

export const PHONE_PATTERN = /^[0-9+()\-\s]*$/;
const PRICE_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

export interface StockIssue {
  requested: number;
  available: number;
}

export interface CartLine {
  productId: string;
  name: string;
  sku: string;
  imageUrl: string | null;
  available: number;
  lowStockThreshold: number;
  listedPricePaise: number;
  unitPricePaise: number;
  priceText: string;
  priceError: string | null;
  quantity: number;
  quantityText: string;
  quantityWarning: string | null;
  /** Set only by a server conflict; a normal edit clamps and clears it. */
  stockIssue: StockIssue | null;
  /** Archived / missing product reported by the API. */
  productIssue: string | null;
  /** Owner-only; absent from Staff responses. */
  unitCostPaise?: number;
}

export interface CartIssue {
  productId: string;
  message: string;
}

export interface CartTotals {
  items: number;
  units: number;
  subtotalPaise: number;
  totalPaise: number;
  overrideCount: number;
  /** Null for Staff, or when a line has no known cost. */
  totalCostPaise: number | null;
  grossProfitPaise: number | null;
  grossMarginPct: number | null;
}

export interface AddProductResult {
  cart: CartLine[];
  added: boolean;
  /** Product row to flash, whether or not the quantity changed. */
  flashId: string | null;
  message: string | null;
}

/* -------------------------------------------------------------------------- */
/* Money input                                                                */
/* -------------------------------------------------------------------------- */

export interface ParsedRupeeInput {
  paise: number | null;
  error: string | null;
}

/** Parses `399`, `399.5`, `399.50`, `1,299.00` and a leading `₹`. */
export function parseRupeeInput(input: string): ParsedRupeeInput {
  const cleaned = input.trim().replace(/^₹\s*/u, "").replace(/,/g, "").replace(/\s+/g, "");

  if (cleaned.length === 0) {
    return { paise: null, error: "Enter a price." };
  }

  const match = PRICE_PATTERN.exec(cleaned);

  if (!match) {
    return { paise: null, error: "Enter a valid price." };
  }

  const whole = Number(match[1]);
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const paise = whole * 100 + Number(fraction);

  if (!Number.isSafeInteger(paise)) {
    return { paise: null, error: "Enter a smaller amount." };
  }

  if (paise > MAX_UNIT_PRICE_PAISE) {
    return {
      paise: null,
      error: `Price cannot be more than ${MAX_UNIT_PRICE_RUPEES_LABEL}.`,
    };
  }

  return { paise, error: null };
}

/** `39900` → `399.00`, used to seed and normalise the rupee input. */
export function formatPaiseInput(paise: number): string {
  if (!Number.isFinite(paise)) {
    return "";
  }

  const safe = Math.max(0, Math.round(paise));
  const whole = Math.floor(safe / 100);
  const fraction = String(safe % 100).padStart(2, "0");

  return `${whole}.${fraction}`;
}

/* -------------------------------------------------------------------------- */
/* Cart                                                                       */
/* -------------------------------------------------------------------------- */

function clampAvailable(value: number | undefined): number {
  const available = Number(value ?? 0);
  return Number.isFinite(available) && available > 0 ? Math.floor(available) : 0;
}

export function productToCartLine(product: SaleEntryProduct): CartLine {
  const listed = Math.max(0, Math.round(Number(product.selling_price_paise) || 0));

  return {
    productId: product.id,
    name: product.name,
    sku: product.sku ?? "—",
    imageUrl: product.image_url ?? null,
    available: clampAvailable(product.stock_quantity),
    lowStockThreshold: Math.max(0, Math.floor(Number(product.low_stock_threshold) || 0)),
    listedPricePaise: listed,
    unitPricePaise: listed,
    priceText: formatPaiseInput(listed),
    priceError: null,
    quantity: 1,
    quantityText: "1",
    quantityWarning: null,
    stockIssue: null,
    productIssue: null,
    unitCostPaise:
      typeof product.purchase_price_paise === "number"
        ? Math.max(0, Math.round(product.purchase_price_paise))
        : undefined,
  };
}

/**
 * Adds a product, or increments the existing line up to available stock.
 * Never creates a duplicate line and never exceeds stock.
 */
export function addProductToCart(cart: CartLine[], product: SaleEntryProduct): AddProductResult {
  const existing = cart.find((line) => line.productId === product.id);

  if (existing) {
    if (existing.available <= 0) {
      return {
        cart,
        added: false,
        flashId: existing.productId,
        message: `${existing.name} is out of stock.`,
      };
    }

    if (existing.quantity >= existing.available) {
      return {
        cart: cart.map((line) =>
          line.productId === existing.productId
            ? { ...line, quantityWarning: `Only ${line.available} available.` }
            : line,
        ),
        added: false,
        flashId: existing.productId,
        message: `Only ${existing.available} available.`,
      };
    }

    const quantity = existing.quantity + 1;

    return {
      cart: cart.map((line) =>
        line.productId === existing.productId
          ? {
              ...line,
              quantity,
              quantityText: String(quantity),
              quantityWarning:
                quantity >= line.available ? `Only ${line.available} available.` : null,
              stockIssue: null,
            }
          : line,
      ),
      added: true,
      flashId: existing.productId,
      message: null,
    };
  }

  if (cart.length >= MAX_CART_LINES) {
    return {
      cart,
      added: false,
      flashId: null,
      message: `A sale can have at most ${MAX_CART_LINES} lines.`,
    };
  }

  if (product.is_active === false) {
    return {
      cart,
      added: false,
      flashId: null,
      message: `${product.name} is no longer available for sale.`,
    };
  }

  if (clampAvailable(product.stock_quantity) <= 0) {
    return {
      cart,
      added: false,
      flashId: null,
      message: `${product.name} is out of stock.`,
    };
  }

  return {
    cart: [...cart, productToCartLine(product)],
    added: true,
    flashId: product.id,
    message: null,
  };
}

/** Clamps a direct quantity entry to 1…available and explains the limit. */
export function setLineQuantity(cart: CartLine[], productId: string, rawValue: string): CartLine[] {
  const digits = rawValue.replace(/[^\d]/g, "");

  // Backspace on an empty field does nothing and never removes the line.
  if (digits.length === 0) {
    return cart;
  }

  return cart.map((line) => {
    if (line.productId !== productId) {
      return line;
    }

    const requested = Number(digits);
    const max = Math.max(1, Math.min(line.available, MAX_LINE_QUANTITY));
    const quantity = Number.isSafeInteger(requested)
      ? Math.min(Math.max(requested, 1), max)
      : line.quantity;
    const clampedLow = Number.isSafeInteger(requested) && requested < 1;
    const clampedHigh = Number.isSafeInteger(requested) && requested > line.available;
    const quantityWarning = clampedLow
      ? "Quantity must be at least 1."
      : clampedHigh
        ? line.available <= 0
          ? "Out of stock."
          : `Only ${line.available} available.`
        : null;

    return {
      ...line,
      quantity,
      quantityText: String(quantity),
      quantityWarning,
      stockIssue: quantity <= line.available ? null : line.stockIssue,
    };
  });
}

/** Stepper helper; keeps the same clamping rules as direct entry. */
export function changeLineQuantity(cart: CartLine[], productId: string, delta: number): CartLine[] {
  const line = cart.find((candidate) => candidate.productId === productId);

  if (!line) {
    return cart;
  }

  return setLineQuantity(cart, productId, String(line.quantity + delta));
}

export function setLinePriceText(
  cart: CartLine[],
  productId: string,
  priceText: string,
): CartLine[] {
  const parsed = parseRupeeInput(priceText);

  return cart.map((line) => {
    if (line.productId !== productId) {
      return line;
    }

    if (parsed.paise === null) {
      return { ...line, priceText, priceError: parsed.error };
    }

    return {
      ...line,
      priceText,
      unitPricePaise: parsed.paise,
      priceError: null,
    };
  });
}

/** Formats a valid price back to two decimals when the field loses focus. */
export function normaliseLinePrice(cart: CartLine[], productId: string): CartLine[] {
  return cart.map((line) =>
    line.productId === productId && line.priceError === null
      ? { ...line, priceText: formatPaiseInput(line.unitPricePaise) }
      : line,
  );
}

/** Price can be 0 (09 §5.3); any difference from the listed price is an override. */
export function isOverridden(line: CartLine): boolean {
  return line.unitPricePaise !== line.listedPricePaise;
}

export function removeLine(cart: CartLine[], productId: string): CartLine[] {
  return cart.filter((line) => line.productId !== productId);
}

export function cartTotals(cart: CartLine[], includeCost: boolean): CartTotals {
  const items = cart.length;
  const units = cart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotalPaise = cart.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0);
  const overrideCount = cart.filter(isOverridden).length;

  const hasAllCosts = includeCost && cart.every((line) => typeof line.unitCostPaise === "number");

  if (!hasAllCosts) {
    return {
      items,
      units,
      subtotalPaise,
      totalPaise: subtotalPaise,
      overrideCount,
      totalCostPaise: null,
      grossProfitPaise: null,
      grossMarginPct: null,
    };
  }

  const totalCostPaise = cart.reduce(
    (sum, line) => sum + (line.unitCostPaise ?? 0) * line.quantity,
    0,
  );
  const grossProfitPaise = subtotalPaise - totalCostPaise;
  const grossMarginPct = subtotalPaise > 0 ? (grossProfitPaise / subtotalPaise) * 100 : null;

  return {
    items,
    units,
    subtotalPaise,
    totalPaise: subtotalPaise,
    overrideCount,
    totalCostPaise,
    grossProfitPaise,
    grossMarginPct,
  };
}

/** Blocking cart problems: stock conflicts, missing products and bad prices. */
export function cartIssues(cart: CartLine[]): CartIssue[] {
  const issues: CartIssue[] = [];

  for (const line of cart) {
    if (line.productIssue) {
      issues.push({ productId: line.productId, message: line.productIssue });
    } else if (line.stockIssue) {
      issues.push({
        productId: line.productId,
        message:
          line.stockIssue.available <= 0
            ? `Out of stock: ${line.name}. Remove this line.`
            : `Only ${line.stockIssue.available} available for ${line.name}. Adjust the quantity.`,
      });
    }

    if (line.priceError) {
      issues.push({ productId: line.productId, message: `${line.name}: ${line.priceError}` });
    }
  }

  return issues;
}

export function cartIsValid(cart: CartLine[]): boolean {
  return (
    cart.length > 0 &&
    cart.length <= MAX_CART_LINES &&
    cart.every(
      (line) =>
        line.quantity >= 1 &&
        line.quantity <= line.available &&
        line.priceError === null &&
        line.productIssue === null &&
        !line.stockIssue,
    )
  );
}

export interface StockConflictItem {
  product_id?: unknown;
  requested?: unknown;
  available?: unknown;
  product_name?: unknown;
}

/** Applies `INSUFFICIENT_STOCK` details without discarding the cart. */
export function applyStockConflicts(cart: CartLine[], items: StockConflictItem[]): CartLine[] {
  const byProduct = new Map<string, StockConflictItem>();

  for (const item of items) {
    if (typeof item?.product_id === "string") {
      byProduct.set(item.product_id, item);
    }
  }

  return cart.map((line) => {
    const conflict = byProduct.get(line.productId);

    if (!conflict) {
      return line;
    }

    const available = clampAvailable(Number(conflict.available));
    const requested = Math.max(
      line.quantity,
      Number.isFinite(Number(conflict.requested)) ? Number(conflict.requested) : line.quantity,
    );

    return {
      ...line,
      available,
      stockIssue: { requested, available },
      quantityWarning: available <= 0 ? "Out of stock." : `Only ${available} available.`,
    };
  });
}

/** Applies `PRODUCT_ARCHIVED` / `NOT_FOUND` details without discarding the cart. */
export function applyProductIssues(
  cart: CartLine[],
  productIds: string[],
  message: string,
): CartLine[] {
  const affected = new Set(productIds);

  return cart.map((line) =>
    affected.has(line.productId) ? { ...line, productIssue: message } : line,
  );
}

/**
 * Fallback for `DUPLICATE_PRODUCT_LINE`: merge repeated products and clamp each
 * merged quantity to the latest known stock.
 */
export function mergeDuplicateLines(cart: CartLine[]): CartLine[] {
  const merged = new Map<string, CartLine>();

  for (const line of cart) {
    const existing = merged.get(line.productId);

    if (!existing) {
      merged.set(line.productId, line);
      continue;
    }

    const quantity = Math.min(existing.quantity + line.quantity, line.available);
    merged.set(line.productId, {
      ...existing,
      quantity,
      quantityText: String(quantity),
      stockIssue: null,
    });
  }

  return [...merged.values()];
}

/* -------------------------------------------------------------------------- */
/* Confirmation and payload                                                   */
/* -------------------------------------------------------------------------- */

export function needsConfirmation(options: {
  totalPaise: number;
  overrideCount: number;
  backdated: boolean;
}): boolean {
  return (
    options.totalPaise >= CONFIRMATION_TOTAL_PAISE || options.overrideCount > 0 || options.backdated
  );
}

export function validateCustomerName(value: string): string | null {
  return value.trim().length > MAX_CUSTOMER_NAME ? "Customer name is too long." : null;
}

export function validateCustomerPhone(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.length > MAX_CUSTOMER_PHONE || !PHONE_PATTERN.test(trimmed)) {
    return "Enter a valid phone number.";
  }

  return null;
}

export function validateNote(value: string): string | null {
  return value.trim().length > MAX_NOTE ? "Note is too long." : null;
}

export function createClientReference(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export interface BuildSaleInput {
  cart: CartLine[];
  clientReference: string;
  soldAt: string;
  paymentMethodId: string;
  customerName: string;
  customerPhone: string;
  note: string;
}

export function buildSaleCreateInput(input: BuildSaleInput): SaleCreateInput {
  const customerName = input.customerName.trim();
  const customerPhone = input.customerPhone.trim();
  const note = input.note.trim();

  return {
    client_reference: input.clientReference,
    sold_at: input.soldAt,
    payment_method_id: input.paymentMethodId,
    customer_name: customerName.length > 0 ? customerName : null,
    customer_phone: customerPhone.length > 0 ? customerPhone : null,
    note: note.length > 0 ? note : null,
    items: input.cart.map((line) => ({
      product_id: line.productId,
      quantity: line.quantity,
      unit_price_paise: line.unitPricePaise,
    })),
  };
}
