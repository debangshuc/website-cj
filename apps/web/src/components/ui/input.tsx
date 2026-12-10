"use client";

import { useId } from "react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";

const control =
  "h-10 w-full rounded-md border border-border bg-surface-sunken px-3 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] ease-[var(--ease-out)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] aria-invalid:border-terracotta-600 disabled:cursor-not-allowed disabled:border-border disabled:bg-bg-subtle disabled:text-ink-muted disabled:shadow-none disabled:opacity-60 read-only:bg-surface read-only:shadow-none";

export interface InputProps extends Omit<ComponentPropsWithoutRef<"input">, "prefix"> {
  label: string;
  hint?: string;
  error?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  containerClassName?: string;
  hideLabel?: boolean;
}

export function Input({
  label,
  hint,
  error,
  prefix,
  suffix,
  containerClassName,
  hideLabel = false,
  className,
  id,
  required,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  const externalDescribedBy = props["aria-describedby"];
  const ariaDescribedBy = [externalDescribedBy, describedBy].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex w-full flex-col gap-1.5", containerClassName)}>
      <label
        className={cn("text-small font-semibold text-ink-muted", hideLabel && "sr-only")}
        htmlFor={inputId}
      >
        {label}
        {required ? <span className="font-normal text-ink-muted"> (required)</span> : null}
      </label>

      <div className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-small text-ink-muted">
            {prefix}
          </span>
        ) : null}

        <input
          aria-describedby={ariaDescribedBy}
          aria-invalid={error ? true : undefined}
          className={cn(control, prefix && "pl-8", suffix && "pr-10", className)}
          id={inputId}
          required={required}
          {...props}
        />

        {suffix ? (
          <span className="absolute inset-y-0 right-3 flex items-center text-small text-ink-muted">
            {suffix}
          </span>
        ) : null}
      </div>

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
