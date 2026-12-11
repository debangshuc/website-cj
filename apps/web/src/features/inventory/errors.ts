import { ApiError } from "@/lib/api";

export const DUPLICATE_SKU_MESSAGE = "This SKU is already used. Try another.";
export const PRODUCT_MODIFIED_MESSAGE =
  "This product changed since you opened it. Reload the latest version or overwrite it.";
export const PRODUCT_NOT_FOUND_MESSAGE = "This product may have been removed or the link is wrong.";

export function messageForError(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Try again.";
}

export function requestIdForError(error: unknown): string | null {
  return error instanceof ApiError ? error.requestId : null;
}

export function isApiErrorCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

export function isProductNotFound(error: unknown): boolean {
  return isApiErrorCode(error, "NOT_FOUND") || (error instanceof ApiError && error.status === 404);
}

interface ServerFieldError {
  field: string;
  message: string;
}

/**
 * FastAPI validation errors arrive as `details.fields = [{ field, message }]`.
 * Older/other shapes put a single field on `details.field`. Both are mapped to
 * the form's field names without trusting the message contents.
 */
export function fieldErrorsFromError(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || typeof error.details !== "object" || error.details === null) {
    return {};
  }

  const details = error.details as {
    field?: unknown;
    message?: unknown;
    fields?: unknown;
  };
  const entries: ServerFieldError[] = [];

  if (Array.isArray(details.fields)) {
    for (const item of details.fields) {
      if (typeof item !== "object" || item === null) {
        continue;
      }

      const record = item as { field?: unknown; message?: unknown };

      if (typeof record.field === "string" && typeof record.message === "string") {
        entries.push({ field: record.field, message: record.message });
      }
    }
  } else if (typeof details.field === "string") {
    entries.push({
      field: details.field,
      message: typeof details.message === "string" ? details.message : "Check this value.",
    });
  }

  const mapped: Record<string, string> = {};

  for (const entry of entries) {
    const field = fieldNameFor(entry.field);

    if (field && !mapped[field]) {
      mapped[field] = entry.message;
    }
  }

  return mapped;
}

const FIELD_ALIASES: Record<string, string> = {
  name: "name",
  sku: "sku",
  description: "description",
  category_id: "category_id",
  category: "category_id",
  purchase_price_paise: "purchase_price",
  selling_price_paise: "selling_price",
  low_stock_threshold: "low_stock_threshold",
  opening_stock: "opening_stock",
  opening_note: "opening_note",
  expected_updated_at: "expected_updated_at",
};

function fieldNameFor(raw: string): string | null {
  const last = raw.split(".").pop() ?? raw;
  return FIELD_ALIASES[last] ?? null;
}
