import type { Metadata } from "next";
import { Suspense } from "react";
import { OwnerGuard } from "@/features/auth/role-guard";
import { SettingsPage, SettingsPageFallback } from "@/features/settings";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsRoute() {
  return (
    <OwnerGuard>
      <Suspense fallback={<SettingsPageFallback />}>
        <SettingsPage />
      </Suspense>
    </OwnerGuard>
  );
}
