"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "./use-auth";
import type { UserRole } from "./types";

export interface RoleGuardProps {
  allow: readonly UserRole[];
  children: ReactNode;
}

/**
 * Client-side role gate for Owner-only routes. The proxy and the API are the
 * real boundary; this keeps Staff from seeing an Owner screen after a direct
 * link. Authorised users see the page immediately, denied users are sent to
 * `/unauthorized` (04-information-architecture.md §3, §9).
 */
export function RoleGuard({ allow, children }: RoleGuardProps) {
  const { status, user } = useAuth();
  const router = useRouter();
  const allowed = user ? allow.includes(user.role) : false;

  useEffect(() => {
    if (status === "authenticated" && user && !allowed) {
      router.replace("/unauthorized");
    }
  }, [allowed, router, status, user]);

  if (status !== "authenticated" || !user) {
    // The app-shell layout's AuthGuard owns loading, error and signed-out states.
    return null;
  }

  if (!allowed) {
    return (
      <div aria-live="polite" className="flex flex-col gap-2 py-10 text-center">
        <h1 className="text-h2 text-ink" id="page-title">
          Access denied
        </h1>
        <p className="text-small text-ink-muted">Taking you to the access-denied page.</p>
      </div>
    );
  }

  return <>{children}</>;
}

/** Owner-only route guard used by Categories, Reports and Settings. */
export function OwnerGuard({ children }: { children: ReactNode }) {
  return <RoleGuard allow={["owner"]}>{children}</RoleGuard>;
}
