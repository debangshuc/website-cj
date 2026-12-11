"use client";

import type { FieldErrors } from "../validation";

export interface FieldErrorSummaryProps {
  errors: FieldErrors | Record<string, string>;
  labels: Record<string, string>;
  fieldIds: Record<string, string>;
}

/** Error summary shown at the top of a long section form. */
export function FieldErrorSummary({ errors, labels, fieldIds }: FieldErrorSummaryProps) {
  const entries = Object.entries(errors).filter((entry): entry is [string, string] =>
    Boolean(entry[1]),
  );

  if (entries.length === 0) {
    return null;
  }

  return (
    <div
      className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
      role="alert"
    >
      <p className="font-semibold">Check the highlighted fields</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {entries.map(([field, message]) => (
          <li key={field}>
            <a className="underline underline-offset-2" href={`#${fieldIds[field] ?? field}`}>
              {labels[field] ?? field}: {message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
