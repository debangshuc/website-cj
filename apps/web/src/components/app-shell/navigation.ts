import {
  ChartNoAxesCombined,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  Tags,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/features/auth/types";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Owner-only routes are hidden from Staff navigation. */
  ownerOnly?: boolean;
  /** Inventory carries the low + out-of-stock count badge (placeholder in FND-07). */
  badge?: "low-stock";
}

/**
 * Navigation order and icons from `docs/specs/04-information-architecture.md`
 * §2. The order is intentional: operational screens first, Owner admin last.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Inventory", href: "/inventory", icon: Package, badge: "low-stock" },
  { label: "Sales", href: "/sales", icon: ReceiptText },
  { label: "Categories", href: "/categories", icon: Tags, ownerOnly: true },
  { label: "Reports", href: "/reports", icon: ChartNoAxesCombined, ownerOnly: true },
  { label: "Settings", href: "/settings", icon: Settings, ownerOnly: true },
];

export function navItemsForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.ownerOnly || role === "owner");
}

/** Detail routes keep their parent list item active (for example `/inventory/abc`). */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function activeNavItem(pathname: string, role: UserRole): NavItem | undefined {
  return navItemsForRole(role).find((item) => isActivePath(pathname, item.href));
}

/** Page title for the sticky top bar. Falls back to the product name. */
export function pageTitleForPath(pathname: string, role: UserRole): string {
  return activeNavItem(pathname, role)?.label ?? "Retro Chibi Inventory";
}
