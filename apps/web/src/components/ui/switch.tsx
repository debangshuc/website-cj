"use client";

import * as SwitchPrimitive from "@radix-ui/react-switch";
import { useId } from "react";
import { cn } from "@/lib/cn";

export interface SwitchProps {
  label: string;
  hint?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
}

export function Switch({
  label,
  hint,
  checked,
  defaultChecked,
  onCheckedChange,
  disabled = false,
  id,
  name,
  className,
}: SwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;
  const hintId = `${switchId}-hint`;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center gap-2.5">
        <SwitchPrimitive.Root
          aria-describedby={hint ? hintId : undefined}
          checked={checked}
          className="peer inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-bg-subtle p-0.5 transition-colors duration-[var(--duration-hover)] disabled:cursor-not-allowed disabled:opacity-40 data-[state=checked]:border-sage-600 data-[state=checked]:bg-sage-600"
          defaultChecked={defaultChecked}
          disabled={disabled}
          id={switchId}
          name={name}
          onCheckedChange={onCheckedChange}
        >
          <SwitchPrimitive.Thumb className="block size-[18px] rounded-full bg-surface-raised shadow-card transition-transform duration-[var(--duration-hover)] data-[state=checked]:translate-x-4" />
        </SwitchPrimitive.Root>
        <label className="cursor-pointer text-body text-ink" htmlFor={switchId}>
          {label}
        </label>
      </div>
      {hint ? (
        <p className="pl-[50px] text-helper text-ink-muted" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
