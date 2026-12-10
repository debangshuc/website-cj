"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export interface MobileDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: DialogPrimitive.DialogContentProps["onCloseAutoFocus"];
  children: ReactNode;
}

/**
 * Below 1024 px the sidebar becomes a modal drawer. Radix Dialog supplies the
 * focus trap, Escape handling, overlay and focus restore; the route effect in
 * `AppShell` closes it when the pathname changes.
 */
export function MobileDrawer({
  open,
  onOpenChange,
  onCloseAutoFocus,
  children,
}: MobileDrawerProps) {
  return (
    <DialogPrimitive.Root onOpenChange={onOpenChange} open={open}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="ds-animate-overlay fixed inset-0 z-50 bg-overlay lg:hidden" />
        <DialogPrimitive.Content
          aria-modal="true"
          className="ds-animate-drawer-left fixed inset-y-0 left-0 z-50 flex w-[min(18rem,85vw)] flex-col border-r border-border bg-surface text-ink shadow-dialog lg:hidden"
          id="mobile-navigation"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Main navigation and account actions.
          </DialogPrimitive.Description>

          <DialogPrimitive.Close asChild>
            <button
              aria-label="Close navigation"
              className="absolute top-2 right-2 inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink"
              type="button"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </DialogPrimitive.Close>

          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
