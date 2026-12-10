"use client";

import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/cn";

export interface CheckboxProps {
  label: string;
  hint?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  value?: string;
  className?: string;
}

export function Checkbox({
  label,
  hint,
  checked,
  defaultChecked,
  onCheckedChange,
  disabled = false,
  id,
  name,
  value,
  className,
}: CheckboxProps) {
  const generatedId = useId();
  const checkboxId = id ?? generatedId;
  const hintId = `${checkboxId}-hint`;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label
        className={cn(
          "flex cursor-pointer items-start gap-2.5 text-body text-ink",
          disabled && "cursor-not-allowed opacity-40",
        )}
        htmlFor={checkboxId}
      >
        <CheckboxPrimitive.Root
          aria-describedby={hint ? hintId : undefined}
          checked={checked}
          className="mt-0.5 flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-sm border border-border-strong bg-surface-raised transition-[background-color,border-color,box-shadow] duration-[var(--duration-hover)] disabled:cursor-not-allowed data-[state=checked]:border-sage-600 data-[state=checked]:bg-sage-600 data-[state=indeterminate]:border-sage-600 data-[state=indeterminate]:bg-sage-600"
          defaultChecked={defaultChecked}
          disabled={disabled}
          id={checkboxId}
          name={name}
          onCheckedChange={onCheckedChange}
          value={value}
        >
          <CheckboxPrimitive.Indicator>
            <Check aria-hidden="true" className="size-3.5 text-white" strokeWidth={2.5} />
          </CheckboxPrimitive.Indicator>
        </CheckboxPrimitive.Root>
        <span>{label}</span>
      </label>
      {hint ? (
        <p className="pl-[28px] text-helper text-ink-muted" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
