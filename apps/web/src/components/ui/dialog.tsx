"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Tooltip } from "./tooltip";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps extends ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> {
  size?: "confirm" | "form";
  showClose?: boolean;
  children: ReactNode;
}

export function DialogContent({
  size = "confirm",
  showClose = true,
  className,
  children,
  ...props
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="ds-animate-overlay fixed inset-0 z-50 bg-overlay" />
      <DialogPrimitive.Content
        aria-modal="true"
        className={cn(
          "ds-animate-dialog fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-xl border border-border bg-surface p-6 text-ink shadow-dialog",
          size === "form"
            ? "max-w-[var(--dialog-width-form)]"
            : "max-w-[var(--dialog-width-confirm)]",
          "max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:p-5",
          className,
        )}
        {...props}
      >
        {children}
        {showClose ? (
          <Tooltip content="Close dialog">
            <DialogPrimitive.Close asChild>
              <button
                aria-label="Close dialog"
                className="absolute top-4 right-4 inline-flex size-9 cursor-pointer items-center justify-center rounded-sm text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink"
                type="button"
              >
                <X aria-hidden="true" className="size-[18px]" />
              </button>
            </DialogPrimitive.Close>
          </Tooltip>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div className={cn("flex flex-col gap-1.5 pr-10", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentPropsWithoutRef<"h2">) {
  return (
    <DialogPrimitive.Title asChild>
      <h2 className={cn("text-dialog-title font-bold text-ink", className)} {...props} />
    </DialogPrimitive.Title>
  );
}

export function DialogDescription({ className, ...props }: ComponentPropsWithoutRef<"p">) {
  return (
    <DialogPrimitive.Description asChild>
      <p className={cn("text-body text-ink-muted", className)} {...props} />
    </DialogPrimitive.Description>
  );
}

export function DialogFooter({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn(
        "mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}
