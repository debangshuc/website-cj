"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AuthGuard } from "@/features/auth/auth-guard";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/lib/cn";
import { MobileDrawer } from "./mobile-drawer";
import { navItemsForRole, pageTitleForPath } from "./navigation";
import { RouteFocus } from "./route-focus";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";

const SIDEBAR_PREFERENCE_KEY = "retro-chibi:sidebar-collapsed";
const COLLAPSED_QUERY = "(min-width: 1024px) and (max-width: 1279px)";

function readSidebarPreference(): boolean | null {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY);
    return stored === "1" ? true : stored === "0" ? false : null;
  } catch {
    return null;
  }
}

function storeSidebarPreference(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, collapsed ? "1" : "0");
  } catch {
    // Preferences are non-sensitive and optional; private mode can refuse writes.
  }
}

export interface AppShellProps {
  children: ReactNode;
  /**
   * Low + out-of-stock count for the Inventory badge. FND-07 renders a
   * placeholder zero until the dashboard/meta endpoint supplies real counts.
   */
  lowStockCount?: number;
}

function ShellLayout({ children, lowStockCount }: Required<AppShellProps>) {
  const { user, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") {
      return false;
    }

    return readSidebarPreference() ?? window.matchMedia(COLLAPSED_QUERY).matches;
  });
  const [signingOut, setSigningOut] = useState(false);
  const navigationButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Radix owns focus while the drawer is open; close it when the router
    // pathname changes (including browser back/forward). This synchronises with
    // the router rather than deriving render state.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- deliberate route-change synchronisation
    setDrawerOpen(false);
  }, [pathname]);

  function toggleCollapsed() {
    setCollapsed((value) => {
      const next = !value;
      storeSidebarPreference(next);
      return next;
    });
  }

  const items = useMemo(() => (user ? navItemsForRole(user.role) : []), [user]);
  const title = user ? pageTitleForPath(pathname, user.role) : "Retro Chibi Inventory";

  if (!user) {
    return null;
  }

  async function handleSignOut() {
    setSigningOut(true);

    try {
      await signOut();
      router.replace("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const sidebarWidth = collapsed
    ? "lg:w-[var(--sidebar-width-collapsed)]"
    : "lg:w-[var(--sidebar-width)]";

  return (
    <>
      <a
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[60] focus:rounded-md focus:border focus:border-border focus:bg-surface focus:px-4 focus:py-2 focus:text-body focus:font-semibold focus:text-ink focus:shadow-dialog"
        href="#main-content"
      >
        Skip to main content
      </a>

      <div className="flex min-h-dvh bg-bg">
        <Sidebar
          className={cn("hidden lg:flex lg:shrink-0 lg:border-r", sidebarWidth)}
          collapsed={collapsed}
          items={items}
          lowStockCount={lowStockCount}
          onSignOut={() => void handleSignOut()}
          onToggleCollapse={toggleCollapsed}
          pathname={pathname}
          signingOut={signingOut}
          user={user}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            drawerOpen={drawerOpen}
            navigationButtonRef={navigationButtonRef}
            onOpenDrawer={() => setDrawerOpen(true)}
            onSignOut={() => void handleSignOut()}
            signingOut={signingOut}
            title={title}
            user={user}
          />

          <main
            aria-labelledby="page-title"
            className="w-full flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8"
            id="main-content"
            tabIndex={-1}
          >
            <div
              className="ds-animate-page mx-auto flex w-full max-w-[var(--content-max)] min-w-0 flex-col"
              key={pathname}
            >
              {children}
            </div>
          </main>
        </div>
      </div>

      <MobileDrawer
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          navigationButtonRef.current?.focus();
        }}
        onOpenChange={setDrawerOpen}
        open={drawerOpen}
      >
        <Sidebar
          className="h-full w-full border-r-0"
          items={items}
          lowStockCount={lowStockCount}
          onNavigate={() => setDrawerOpen(false)}
          onSignOut={() => void handleSignOut()}
          pathname={pathname}
          signingOut={signingOut}
          user={user}
        />
      </MobileDrawer>

      <RouteFocus />
    </>
  );
}

/**
 * Signed-in application frame. `AuthGuard` owns session states; this component
 * owns the sidebar, sticky top bar, role-aware navigation and the mobile
 * drawer. Routes live in the `(app)` group so `/` stays the Dashboard URL.
 */
export function AppShell({ children, lowStockCount = 0 }: AppShellProps) {
  return (
    <AuthGuard>
      <ShellLayout lowStockCount={lowStockCount}>{children}</ShellLayout>
    </AuthGuard>
  );
}
