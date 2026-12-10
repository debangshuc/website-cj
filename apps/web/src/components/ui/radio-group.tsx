"use client";

import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { useId } from "react";
import { cn } from "@/lib/cn";

export interface RadioOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  label: string;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  name?: string;
  id?: string;
  orientation?: "horizontal" | "vertical";
  className?: string;
}

export function RadioGroup({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  name,
  id,
  orientation = "vertical",
  className,
}: RadioGroupProps) {
  const generatedId = useId();
  const groupId = id ?? generatedId;
  const labelId = `${groupId}-label`;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <span className="text-small font-semibold text-ink-muted" id={labelId}>
        {label}
      </span>
      <RadioGroupPrimitive.Root
        aria-labelledby={labelId}
        className={cn(
          "flex gap-3",
          orientation === "vertical" ? "flex-col" : "flex-row flex-wrap gap-x-5",
        )}
        defaultValue={defaultValue}
        disabled={disabled}
        name={name}
        onValueChange={onValueChange}
        orientation={orientation}
        value={value}
      >
        {options.map((option) => {
          const optionId = `${groupId}-${option.value}`;

          return (
            <div className="flex flex-col gap-1" key={option.value}>
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 text-body text-ink",
                  (disabled || option.disabled) && "cursor-not-allowed opacity-40",
                )}
                htmlFor={optionId}
              >
                <RadioGroupPrimitive.Item
                  className="flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface-raised transition-[border-color,box-shadow] duration-[var(--duration-hover)] data-[state=checked]:border-sage-600"
                  disabled={option.disabled}
                  id={optionId}
                  value={option.value}
                >
                  <RadioGroupPrimitive.Indicator className="size-2.5 rounded-full bg-sage-600" />
                </RadioGroupPrimitive.Item>
                {option.label}
              </label>
              {option.hint ? (
                <p className="pl-[28px] text-helper text-ink-muted">{option.hint}</p>
              ) : null}
            </div>
          );
        })}
      </RadioGroupPrimitive.Root>
    </div>
  );
}
