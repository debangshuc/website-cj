/** SKU rules shared by the product form (09-business-rules.md §3.1–3.2). */

export const SKU_MIN_LENGTH = 2;
export const SKU_MAX_LENGTH = 40;
export const SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;

export const DUPLICATE_SKU_MESSAGE = "This SKU is already used. Try another.";
export const INVALID_SKU_MESSAGE =
  "Use 2–40 letters, numbers, dots, dashes or underscores. Start with a letter or number.";

export function normaliseSku(value: string): string {
  return value.trim();
}

/** Returns an error message, or null when the SKU can be submitted. */
export function validateSku(value: string): string | null {
  const sku = normaliseSku(value);

  if (sku.length === 0) {
    return "Enter or generate a SKU.";
  }

  if (sku.length < SKU_MIN_LENGTH) {
    return "SKU must be at least 2 characters.";
  }

  if (sku.length > SKU_MAX_LENGTH) {
    return `Keep the SKU to ${SKU_MAX_LENGTH} characters or fewer.`;
  }

  if (!SKU_PATTERN.test(sku)) {
    return INVALID_SKU_MESSAGE;
  }

  return null;
}

/** The server owns uniqueness; this keeps the field friendly to type into. */
export function sanitiseSkuInput(value: string): string {
  return value.slice(0, SKU_MAX_LENGTH);
}
