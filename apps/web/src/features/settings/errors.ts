import { ApiError } from "@/lib/api";

export const DUPLICATE_PAYMENT_METHOD_MESSAGE = "A payment method with this name already exists.";
export const LAST_ACTIVE_PAYMENT_METHOD_MESSAGE = "At least one payment method must stay active.";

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

/** Server field errors use dotted locations such as `body.business_name`. */
export function fieldErrorsFromError(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.status !== 422) {
    return {};
  }

  const details = error.details;

  if (typeof details !== "object" || details === null || !("fields" in details)) {
    return {};
  }

  const rawFields = (details as { fields?: unknown }).fields;

  if (!Array.isArray(rawFields)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const rawField of rawFields) {
    if (typeof rawField !== "object" || rawField === null) {
      continue;
    }

    const field = (rawField as { field?: unknown }).field;
    const message = (rawField as { message?: unknown }).message;

    if (typeof field !== "string" || typeof message !== "string") {
      continue;
    }

    result[field.split(".").pop() ?? field] = message;
  }

  return result;
}
