import { ApiError } from "@/lib/api";

export function messageForError(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Try again.";
}

export function requestIdForError(error: unknown): string | null {
  return error instanceof ApiError ? error.requestId : null;
}
