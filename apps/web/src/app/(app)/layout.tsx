import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/app-shell";

/**
 * Signed-in route group. Grouping keeps the Dashboard at `/` while every
 * application screen shares the persistent shell.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
