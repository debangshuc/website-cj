"use client";

import { Menu } from "lucide-react";
import type { Ref } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import type { AuthProfile } from "@/features/auth/types";
import { UserMenu } from "./user-menu";

export interface TopBarProps {
  title: string;
  user: AuthProfile;
  drawerOpen: boolean;
  onOpenDrawer: () => void;
  navigationButtonRef?: Ref<HTMLButtonElement>;
  signingOut: boolean;
  onSignOut: () => void;
}

/**
 * Sticky top bar: menu trigger below 1024 px, the current page title and the
 * account menu. Height follows the responsive scale (72 / 64 / 56 px).
 */
export function TopBar({
  title,
  user,
  drawerOpen,
  onOpenDrawer,
  navigationButtonRef,
  signingOut,
  onSignOut,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-4 md:h-16 md:px-5 lg:h-[72px] lg:px-8">
      <Tooltip content="Open navigation">
        <button
          aria-controls={drawerOpen ? "mobile-navigation" : undefined}
          aria-expanded={drawerOpen}
          aria-label="Open navigation"
          className="inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink lg:hidden"
          onClick={onOpenDrawer}
          ref={navigationButtonRef}
          type="button"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </Tooltip>

      <p className="min-w-0 flex-1 truncate text-h3 font-semibold text-ink">{title}</p>

      <UserMenu onSignOut={onSignOut} signingOut={signingOut} user={user} />
    </header>
  );
}
