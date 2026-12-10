import Image from "next/image";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION?.trim() || "0.1.0";

/**
 * Shared frame for `/login`, `/forgot-password`, `/reset-password` and
 * `/invite` (08-screens/01-auth.md §1). The magenta lives only inside the logo
 * asset; the rest of the surface uses the warm design tokens.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-background min-h-dvh">
      <div className="mx-auto grid min-h-dvh max-w-[1440px] lg:grid-cols-2">
        <main className="flex min-h-dvh flex-col items-center justify-center gap-5 px-4 py-8 sm:px-6">
          <div className="flex w-full max-w-[420px] flex-col items-center gap-3 text-center">
            <Image
              alt="Retro Chibi"
              className="size-16 rounded-sm"
              height={64}
              priority
              src="/brand/logo.jpeg"
              width={64}
            />
            <p className="text-body-strong text-ink">Retro Chibi Inventory</p>
          </div>

          <Card className="w-full max-w-[420px] rounded-xl p-6 shadow-neu sm:p-7">
            {children}

            <footer className="mt-6 border-t border-border pt-4 text-center text-helper text-ink-muted">
              Internal system · Retro Chibi · v{APP_VERSION}
            </footer>
          </Card>
        </main>

        <aside className="hidden border-l border-border bg-bg-subtle p-10 lg:flex lg:items-center lg:justify-center">
          <p className="max-w-xs text-h2 text-ink-muted">
            Stock, sales and profit in one calm place.
          </p>
        </aside>
      </div>
    </div>
  );
}
