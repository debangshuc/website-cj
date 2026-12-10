"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Tooltip } from "./tooltip";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export interface SheetContentProps extends ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> {
  children: ReactNode;
  showClose?: boolean;
}

export function SheetContent({
  className,
  children,
  showClose = true,
  ...props
}: SheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="ds-animate-overlay fixed inset-0 z-50 bg-overlay" />
      <DialogPrimitive.Content
        aria-modal="true"
        className={cn(
          "ds-animate-sheet fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-surface text-ink shadow-dialog sm:max-w-[var(--sheet-width)]",
          className,
        )}
        {...props}
      >
        {children}
        {showClose ? (
          <Tooltip content="Close panel">
            <DialogPrimitive.Close asChild>
              <button
                aria-label="Close panel"
                className="absolute top-5 right-5 inline-flex size-9 cursor-pointer items-center justify-center rounded-sm text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink"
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

export function SheetHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn("flex shrink-0 flex-col gap-1.5 border-b border-border p-6 pr-16", className)}
      {...props}
    />
  );
}

export function SheetTitle({ className, ...props }: ComponentPropsWithoutRef<"h2">) {
  return (
    <DialogPrimitive.Title asChild>
      <h2 className={cn("text-dialog-title font-bold text-ink", className)} {...props} />
    </DialogPrimitive.Title>
  );
}

export function SheetDescription({ className, ...props }: ComponentPropsWithoutRef<"p">) {
  return (
    <DialogPrimitive.Description asChild>
      <p className={cn("text-body text-ink-muted", className)} {...props} />
    </DialogPrimitive.Description>
  );
}

export function SheetBody({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div className={cn("flex-1 overflow-y-auto p-6", className)} {...props} />;
}

export function SheetFooter({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn(
        "sticky bottom-0 flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}
