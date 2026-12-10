"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { Input, type InputProps } from "@/components/ui/input";

export type PasswordInputProps = Omit<InputProps, "type" | "suffix">;

/**
 * Password field with a labelled show/hide control (08-screens/01-auth.md §8).
 */
export function PasswordInput({ id, disabled, ...props }: PasswordInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);

  return (
    <Input
      {...props}
      disabled={disabled}
      id={inputId}
      suffix={
        <button
          aria-controls={inputId}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="-mr-2 inline-flex size-10 items-center justify-center rounded-sm text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-bg-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          disabled={disabled}
          onClick={() => setVisible((current) => !current)}
          type="button"
        >
          {visible ? (
            <EyeOff aria-hidden="true" className="size-[18px]" />
          ) : (
            <Eye aria-hidden="true" className="size-[18px]" />
          )}
        </button>
      }
      type={visible ? "text" : "password"}
    />
  );
}
