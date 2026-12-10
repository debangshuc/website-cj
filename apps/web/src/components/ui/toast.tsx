"use client";

import * as ToastPrimitive from "@radix-ui/react-toast";
import { X } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Tooltip } from "./tooltip";

export const ToastProvider = ToastPrimitive.Provider;

export interface ToastViewportProps extends ComponentPropsWithoutRef<
  typeof ToastPrimitive.Viewport
> {
  label?: string;
}

export function ToastViewport({
  className,
  label = "Notifications",
  ...props
}: ToastViewportProps) {
  return (
    <ToastPrimitive.Viewport
      className={cn(
        "fixed top-4 right-4 z-[100] flex w-[var(--toast-width)] max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none max-sm:top-auto max-sm:right-4 max-sm:bottom-[max(1rem,env(safe-area-inset-bottom))] max-sm:left-4 max-sm:w-auto",
        className,
      )}
      label={label}
      {...props}
    />
  );
}

export type ToastTone = "success" | "error" | "info";

const toneClasses: Record<ToastTone, string> = {
  success: "border-sage-200",
  error: "border-terracotta-600/40",
  info: "border-border",
};

export interface ToastProps extends Omit<
  ComponentPropsWithoutRef<typeof ToastPrimitive.Root>,
  "type"
> {
  tone?: ToastTone;
  children: ReactNode;
}

export function Toast({ tone = "success", className, children, ...props }: ToastProps) {
  const isError = tone === "error";

  return (
    <ToastPrimitive.Root
      aria-live={isError ? "assertive" : "polite"}
      className={cn(
        "ds-animate-toast flex w-full items-start gap-3 rounded-md border bg-surface p-4 text-ink shadow-dialog",
        toneClasses[tone],
        className,
      )}
      duration={isError ? Infinity : 4000}
      role={isError ? "alert" : "status"}
      type={isError ? "foreground" : "background"}
      {...props}
    >
      {children}
    </ToastPrimitive.Root>
  );
}

export function ToastTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof ToastPrimitive.Title>) {
  return <ToastPrimitive.Title className={cn("text-body-strong text-ink", className)} {...props} />;
}

export function ToastDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof ToastPrimitive.Description>) {
  return (
    <ToastPrimitive.Description className={cn("text-small text-ink-muted", className)} {...props} />
  );
}

export function ToastAction({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof ToastPrimitive.Action>) {
  return (
    <ToastPrimitive.Action
      className={cn(
        "rounded-sm border border-border px-2.5 py-1.5 text-small font-semibold text-sage-700 hover:bg-sage-50",
        className,
      )}
      {...props}
    />
  );
}

export function ToastClose({ className, ...props }: ComponentPropsWithoutRef<"button">) {
  return (
    <Tooltip content="Dismiss notification">
      <ToastPrimitive.Close asChild>
        <button
          aria-label="Dismiss notification"
          className={cn(
            "ml-auto inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm text-ink-muted hover:bg-sage-50 hover:text-ink",
            className,
          )}
          type="button"
          {...props}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </ToastPrimitive.Close>
    </Tooltip>
  );
}
