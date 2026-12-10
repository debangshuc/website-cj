"use client";

import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { AuthProfile } from "@/features/auth/types";
import { cn } from "@/lib/cn";
import { Tooltip } from "@/components/ui/tooltip";
import { isActivePath, type NavItem } from "./navigation";
import { initialsFor, roleLabel } from "./user-menu";

export interface SidebarProps {
  items: NavItem[];
  pathname: string;
  user: AuthProfile;
  lowStockCount: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  signingOut: boolean;
  onSignOut: () => void;
  className?: string;
}

function NavLink({
  item,
  active,
  collapsed,
  lowStockCount,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  lowStockCount: number;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const showBadge = item.badge === "low-stock" && lowStockCount > 0;

  const link = (
    <Link
      aria-current={active ? "page" : undefined}
      aria-label={showBadge ? `${item.label}, ${lowStockCount} low or out of stock` : undefined}
      className={cn(
        "relative flex min-h-11 items-center gap-3 rounded-md px-3 text-body transition-[background-color,box-shadow,color] duration-[var(--duration-hover)] ease-[var(--ease-out)]",
        collapsed && "lg:justify-center lg:px-0",
        active
          ? "bg-sage-100 font-semibold text-ink shadow-neu-sm"
          : "text-ink-muted hover:bg-surface-raised hover:text-ink hover:shadow-neu-sm",
      )}
      href={item.href}
      onClick={onNavigate}
    >
      {active ? (
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-0 h-6 w-[3px] -translate-y-1/2 rounded-full bg-sage-600"
        />
      ) : null}
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      <span className={cn("truncate", collapsed && "lg:sr-only")}>{item.label}</span>
      {showBadge ? (
        <span
          aria-hidden="true"
          className={cn(
            "ml-auto inline-flex min-w-6 items-center justify-center rounded-full bg-ochre-100 px-1.5 py-0.5 text-helper font-semibold text-ochre-700 tabular-nums",
            collapsed && "lg:hidden",
          )}
        >
          {lowStockCount}
        </span>
      ) : null}
    </Link>
  );

  return (
    <li>
      {collapsed ? (
        <Tooltip content={item.label} side="right">
          {link}
        </Tooltip>
      ) : (
        link
      )}
    </li>
  );
}

/**
 * Persistent desktop sidebar and the content of the mobile drawer. The layout
 * is the same at both sizes; only the surrounding container and collapse
 * affordance differ (04-information-architecture.md §2, §7).
 */
export function Sidebar({
  items,
  pathname,
  user,
  lowStockCount,
  collapsed = false,
  onToggleCollapse,
  onNavigate,
  signingOut,
  onSignOut,
  className,
}: SidebarProps) {
  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "flex flex-col border-border bg-surface text-ink transition-[width] duration-[var(--duration-drawer)] ease-[var(--ease-out)]",
        className,
      )}
    >
      <div className="flex h-14 shrink-0 items-center border-b border-border px-3 md:h-16 lg:h-[72px]">
        <Link
          className={cn(
            "flex min-h-11 min-w-0 items-center gap-3 rounded-md",
            collapsed && "lg:w-full lg:justify-center",
          )}
          href="/"
          onClick={onNavigate}
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-sm border border-border bg-surface">
            <Image
              alt=""
              className="size-8 rounded-[4px] object-cover"
              height={32}
              src="/brand/logo.jpeg"
              width={32}
            />
          </span>
          <span className={cn("truncate text-h3 font-bold text-ink", collapsed && "lg:sr-only")}>
            Retro Chibi
          </span>
        </Link>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <NavLink
              active={isActivePath(pathname, item.href)}
              collapsed={collapsed}
              item={item}
              key={item.href}
              lowStockCount={lowStockCount}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </nav>

      {onToggleCollapse ? (
        <div className="border-t border-border px-3 py-2">
          <button
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            className={cn(
              "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-small text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink",
              collapsed && "lg:justify-center lg:px-0",
            )}
            onClick={onToggleCollapse}
            type="button"
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" className="size-5 shrink-0" />
            ) : (
              <PanelLeftClose aria-hidden="true" className="size-5 shrink-0" />
            )}
            <span className={cn(collapsed && "lg:sr-only")}>
              {collapsed ? "Expand" : "Collapse"}
            </span>
          </button>
        </div>
      ) : null}

      <div className="border-t border-border p-3">
        <div
          className={cn(
            "flex min-w-0 items-center gap-2 rounded-md px-2 py-2",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sage-100 text-small font-semibold text-sage-700"
          >
            {initialsFor(user.full_name, user.email)}
          </span>
          <span className={cn("flex min-w-0 flex-col", collapsed && "lg:sr-only")}>
            <span className="truncate text-small font-semibold text-ink">{user.full_name}</span>
            <span className="text-helper text-ink-muted">{roleLabel(user.role)}</span>
          </span>
        </div>

        <button
          className={cn(
            "mt-1 flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-small text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink disabled:cursor-progress disabled:opacity-60",
            collapsed && "lg:justify-center lg:px-0",
          )}
          disabled={signingOut}
          onClick={onSignOut}
          type="button"
        >
          <LogOut aria-hidden="true" className="size-5 shrink-0" />
          <span className={cn(collapsed && "lg:sr-only")}>
            {signingOut ? "Signing out…" : "Sign out"}
          </span>
        </button>
      </div>
    </aside>
  );
}
