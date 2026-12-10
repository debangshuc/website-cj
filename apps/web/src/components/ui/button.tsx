"use client";

import { Slot } from "@radix-ui/react-slot";
import { LoaderCircle } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-[background-color,box-shadow,color] duration-[var(--duration-button)] ease-[var(--ease-out)] select-none disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none aria-busy:cursor-progress";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-sage-600 text-white shadow-neu-sm hover:bg-sage-700 active:bg-sage-800",
  secondary:
    "border border-border bg-surface-raised text-ink shadow-neu-sm hover:bg-surface active:shadow-well",
  ghost: "text-ink-muted hover:bg-sage-50 hover:text-ink active:bg-sage-100",
  danger:
    "border border-terracotta-600/40 text-terracotta-600 hover:bg-terracotta-100 active:shadow-well",
  link: "text-sage-700 underline-offset-4 hover:underline",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-small",
  md: "h-10 px-4 text-body",
  lg: "h-12 px-5 text-body",
};

export interface ButtonProps extends ComponentPropsWithoutRef<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  asChild?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  leadingIcon,
  trailingIcon,
  asChild = false,
  className,
  children,
  disabled,
  type,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : "button";
  const isDisabled = disabled || loading;

  if (asChild) {
    return (
      <Component
        className={cn(base, variants[variant], sizes[size], className)}
        data-variant={variant}
        {...props}
      >
        {children}
      </Component>
    );
  }

  return (
    <Component
      aria-busy={loading || undefined}
      className={cn(
        base,
        variants[variant],
        sizes[size],
        className,
        loading && "disabled:opacity-100",
      )}
      data-loading={loading ? "true" : undefined}
      data-variant={variant}
      disabled={asChild ? undefined : isDisabled}
      type={asChild ? undefined : (type ?? "button")}
      {...props}
    >
      {loading ? (
        <LoaderCircle aria-hidden="true" className="size-[18px] animate-spin" />
      ) : (
        leadingIcon
      )}
      {children}
      {!loading && trailingIcon}
    </Component>
  );
}
