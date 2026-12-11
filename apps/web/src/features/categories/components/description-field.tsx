"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";

export interface DescriptionFieldProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  maxLength: number;
  disabled?: boolean;
}

/** Native textarea styled to match the FND-04 input primitive. */
export function DescriptionField({
  value,
  onChange,
  error,
  maxLength,
  disabled = false,
}: DescriptionFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : hintId;

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-small font-semibold text-ink-muted" htmlFor={id}>
          Description
        </label>
        <span className="text-helper text-ink-muted tabular-nums">
          {value.length} / {maxLength}
        </span>
      </div>

      <textarea
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        className={cn(
          "min-h-24 w-full rounded-md border border-border bg-surface-sunken px-3 py-2.5 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] ease-[var(--ease-out)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:border-border disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none aria-invalid:border-terracotta-600",
        )}
        disabled={disabled}
        id={id}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        value={value}
      />

      {error ? (
        <p className="text-helper text-terracotta-600" id={errorId} role="alert">
          {error}
        </p>
      ) : (
        <p className="text-helper text-ink-muted" id={hintId}>
          Optional. Shown in the categories table and product pickers.
        </p>
      )}
    </div>
  );
}
