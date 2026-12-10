"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface SelectItem {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  items: readonly SelectItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  label: string;
  placeholder?: string;
  hint?: string;
  error?: string;
  hideLabel?: boolean;
  disabled?: boolean;
  name?: string;
  id?: string;
  className?: string;
  triggerClassName?: string;
  required?: boolean;
}

export function Select({
  items,
  value,
  defaultValue,
  onValueChange,
  label,
  placeholder = "Select an option",
  hint,
  error,
  hideLabel = false,
  disabled = false,
  name,
  id,
  className,
  triggerClassName,
  required = false,
}: SelectProps) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const labelId = `${triggerId}-label`;
  const hintId = `${triggerId}-hint`;
  const errorId = `${triggerId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      <span
        className={cn("text-small font-semibold text-ink-muted", hideLabel && "sr-only")}
        id={labelId}
      >
        {label}
        {required ? <span className="font-normal text-ink-muted"> (required)</span> : null}
      </span>

      <SelectPrimitive.Root
        defaultValue={defaultValue}
        disabled={disabled}
        name={name}
        onValueChange={onValueChange}
        required={required}
        value={value}
      >
        <SelectPrimitive.Trigger
          aria-describedby={describedBy || undefined}
          aria-invalid={error ? true : undefined}
          aria-labelledby={labelId}
          className={cn(
            "flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-surface-sunken px-3 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none aria-invalid:border-terracotta-600 data-[placeholder]:text-ink-muted [&>span]:min-w-0 [&>span]:truncate",
            triggerClassName,
          )}
          id={triggerId}
        >
          <SelectPrimitive.Value placeholder={placeholder} />
          <SelectPrimitive.Icon asChild>
            <ChevronDown aria-hidden="true" className="size-[18px] shrink-0 text-ink-muted" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>

        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            className="z-50 max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-sm border border-border bg-surface p-1 text-body text-ink shadow-dialog"
            position="popper"
            sideOffset={4}
          >
            <SelectPrimitive.Viewport>
              {items.map((item) => (
                <SelectPrimitive.Item
                  className="relative flex h-9 cursor-pointer items-center rounded-sm py-2 pr-8 pl-3 outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-sage-50 data-[highlighted]:text-ink"
                  disabled={item.disabled}
                  key={item.value}
                  value={item.value}
                >
                  <SelectPrimitive.ItemText>{item.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-2 flex items-center">
                    <Check aria-hidden="true" className="size-4 text-sage-600" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>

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
