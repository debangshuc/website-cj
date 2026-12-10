"use client";

import { ChevronDown, LogOut } from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AuthProfile } from "@/features/auth/types";
import { cn } from "@/lib/cn";

export function initialsFor(name: string, email: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);

  if (words.length === 0) {
    return email.trim().slice(0, 1).toUpperCase() || "?";
  }

  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export function roleLabel(role: AuthProfile["role"]): string {
  return role === "owner" ? "Owner" : "Staff";
}

export interface UserMenuProps {
  user: AuthProfile;
  signingOut: boolean;
  onSignOut: () => void;
  className?: string;
}

/**
 * Top-bar account menu. The trigger keeps the user's name and role visible;
 * the menu holds the sign-out action (04-information-architecture.md §2).
 */
export function UserMenu({ user, signingOut, onSignOut, className }: UserMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu onOpenChange={setOpen} open={open}>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={`Account menu for ${user.full_name}`}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-transparent px-1.5 py-1 text-left transition-[background-color,box-shadow] duration-[var(--duration-hover)] hover:border-border hover:bg-surface-raised hover:shadow-neu-sm",
            className,
          )}
          type="button"
        >
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sage-100 text-small font-semibold text-sage-700"
          >
            {initialsFor(user.full_name, user.email)}
          </span>
          <span className="hidden min-w-0 flex-col sm:flex">
            <span className="truncate text-small font-semibold text-ink">{user.full_name}</span>
            <span className="text-helper text-ink-muted">{roleLabel(user.role)}</span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent>
        <DropdownMenuLabel>
          {user.full_name} · {roleLabel(user.role)}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={signingOut}
          icon={<LogOut aria-hidden="true" className="size-4" />}
          onSelect={() => onSignOut()}
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
