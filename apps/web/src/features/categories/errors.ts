import { ApiError } from "@/lib/api";

export const DUPLICATE_CATEGORY_MESSAGE = "A category with this name already exists.";

export function messageForError(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Try again.";
}

export function requestIdForError(error: unknown): string | null {
  return error instanceof ApiError ? error.requestId : null;
}

/** `409 CATEGORY_IN_USE` carries the current active-product count in details. */
export function productCountFromError(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== "CATEGORY_IN_USE") {
    return null;
  }

  const details = error.details;

  if (typeof details !== "object" || details === null || !("product_count" in details)) {
    return null;
  }

  const raw = (details as { product_count?: unknown }).product_count;

  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) {
    return raw;
  }

  if (typeof raw === "string" && /^\d+$/.test(raw)) {
    return Number(raw);
  }

  return null;
}
