"use client";

import { LoaderCircle, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { buildLoginPath, sanitizeReturnTo } from "@/lib/auth/return-to";
import { useAuth } from "./use-auth";

function FullPageStatus({
  heading,
  description,
  busy = false,
}: {
  heading: string;
  description: string;
  busy?: boolean;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div aria-live="polite" className="flex max-w-sm flex-col items-center gap-3 text-center">
        {busy ? (
          <LoaderCircle aria-hidden="true" className="size-6 animate-spin text-sage-600" />
        ) : null}
        <h1 className="text-h2 text-ink">{heading}</h1>
        <p className="text-small text-ink-muted">{description}</p>
      </div>
    </main>
  );
}

/**
 * Client-side route guard. The proxy performs the first signed-out redirect;
 * this guard covers session loss that happens while the app is open.
 */
export function AuthGuard({ children }: { children: ReactNode }) {
  const { status, message, retry } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status !== "unauthenticated" || typeof window === "undefined") {
      return;
    }

    const pathname = window.location.pathname;

    if (pathname === "/login") {
      return;
    }

    const returnTo = sanitizeReturnTo(`${pathname}${window.location.search}`);
    router.replace(buildLoginPath(returnTo));
  }, [router, status]);

  if (status === "loading") {
    return (
      <FullPageStatus
        busy
        description="Checking your session before loading this page."
        heading="One moment"
      />
    );
  }

  if (status === "error") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
        <Card className="w-full max-w-md p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-terracotta-100 text-terracotta-600">
              <ShieldAlert aria-hidden="true" className="size-5" />
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h1 className="text-h2 text-ink">We couldn&apos;t verify your session</h1>
              <p className="text-small text-ink-muted">
                {message ?? "Check your connection and try again."}
              </p>
              <Button className="mt-2 self-start" onClick={() => void retry()} variant="secondary">
                Try again
              </Button>
            </div>
          </div>
        </Card>
      </main>
    );
  }

  if (status !== "authenticated") {
    return (
      <FullPageStatus
        busy
        description="Taking you to the sign-in page."
        heading="Redirecting to sign in"
      />
    );
  }

  return <>{children}</>;
}
