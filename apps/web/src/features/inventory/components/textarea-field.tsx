"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";

export interface TextareaFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  maxLength: number;
  rows?: number;
  disabled?: boolean;
  id?: string;
}

/** Native textarea styled to match the design-system input primitive. */
export function TextareaField({
  label,
  value,
  onChange,
  hint,
  error,
  maxLength,
  rows = 3,
  disabled = false,
  id,
}: TextareaFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-small font-semibold text-ink-muted" htmlFor={fieldId}>
          {label}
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
        id={fieldId}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        value={value}
      />

      {error ? (
        <p className="text-helper text-terracotta-600" id={errorId} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-helper text-ink-muted" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
