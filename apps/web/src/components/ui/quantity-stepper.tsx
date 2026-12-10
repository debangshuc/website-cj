"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import type { ChangeEvent, FocusEvent } from "react";
import { cn } from "@/lib/cn";
import { Tooltip } from "./tooltip";

export interface QuantityStepperProps {
  label: string;
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Explains the limit, for example "Only 3 units available". */
  hint?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function QuantityStepper({
  label,
  value,
  defaultValue = 1,
  onChange,
  min = 1,
  max = 100000,
  disabled = false,
  id,
  className,
  hint,
}: QuantityStepperProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const [internalValue, setInternalValue] = useState(() => clamp(defaultValue, min, max));
  const currentValue = clamp(value ?? internalValue, min, max);

  function commit(nextValue: number) {
    const next = clamp(nextValue, min, max);
    if (value === undefined) {
      setInternalValue(next);
    }
    onChange?.(next);
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    const digits = event.target.value.replace(/[^\d]/g, "");
    if (digits === "") {
      if (value === undefined) {
        setInternalValue(min);
      }
      return;
    }
    commit(Number(digits));
  }

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    if (event.target.value === "") {
      commit(min);
    }
    commit(Number(event.target.value.replace(/[^\d]/g, "")) || min);
  }

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      <label className="text-small font-semibold text-ink-muted" htmlFor={inputId}>
        {label}
      </label>

      <div
        className={cn(
          "inline-flex h-10 w-fit items-center overflow-hidden rounded-md border border-border bg-surface-sunken shadow-well",
          disabled && "cursor-not-allowed bg-bg-subtle text-ink-muted opacity-60 shadow-none",
        )}
      >
        <Tooltip content="Decrease quantity">
          <button
            aria-label="Decrease quantity"
            className="inline-flex size-9 cursor-pointer items-center justify-center text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            disabled={disabled || currentValue <= min}
            onClick={() => commit(currentValue - 1)}
            type="button"
          >
            <Minus aria-hidden="true" className="size-4" />
          </button>
        </Tooltip>

        <input
          aria-describedby={hint ? hintId : undefined}
          className="h-full w-14 border-x border-border bg-transparent text-center text-body text-ink tabular-nums outline-none disabled:cursor-not-allowed"
          disabled={disabled}
          id={inputId}
          inputMode="numeric"
          onBlur={handleBlur}
          onChange={handleInput}
          onFocus={(event) => event.currentTarget.select()}
          type="text"
          value={String(currentValue)}
        />

        <Tooltip content="Increase quantity">
          <button
            aria-label="Increase quantity"
            className="inline-flex size-9 cursor-pointer items-center justify-center text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            disabled={disabled || currentValue >= max}
            onClick={() => commit(currentValue + 1)}
            type="button"
          >
            <Plus aria-hidden="true" className="size-4" />
          </button>
        </Tooltip>
      </div>

      {hint ? (
        <p className="text-helper text-ink-muted" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
