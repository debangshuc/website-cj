"use client";

import { ShieldX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AuthGuard } from "../auth-guard";
import { AuthLayout } from "../components/auth-layout";
import { useAuth } from "../use-auth";

function UnauthorizedContent() {
  const { signOut } = useAuth();
  const router = useRouter();

  async function handleSignOut() {
    await signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <AuthLayout>
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
          <ShieldX aria-hidden="true" className="size-7" />
        </span>

        <div className="flex flex-col gap-1.5">
          <h1 className="text-h2 text-ink">You don&apos;t have access to this page</h1>
          <p className="text-small text-ink-muted">
            Staff accounts can use the dashboard, inventory and sales.
          </p>
        </div>

        <div className="mt-1 flex w-full flex-col gap-2">
          <Button asChild className="w-full" size="lg">
            <Link href="/">Go to dashboard</Link>
          </Button>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              onClick={() => router.refresh()}
              size="md"
              variant="secondary"
            >
              Refresh
            </Button>
            <Button
              className="flex-1"
              onClick={() => void handleSignOut()}
              size="md"
              variant="secondary"
            >
              Sign out
            </Button>
          </div>
        </div>
      </div>
    </AuthLayout>
  );
}

export function UnauthorizedPage() {
  return (
    <AuthGuard>
      <UnauthorizedContent />
    </AuthGuard>
  );
}
