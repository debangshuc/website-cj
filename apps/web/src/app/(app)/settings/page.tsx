import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/app-shell/placeholder-page";
import { OwnerGuard } from "@/features/auth/role-guard";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsRoute() {
  return (
    <OwnerGuard>
      <PlaceholderPage
        description="Business, receipt and user settings are available to Owner accounts only. Staff are sent to the access-denied page instead."
        next="FE-SET-01 to FE-SET-03 add the settings tabs, user management, exports and storage usage."
        title="Settings"
      />
    </OwnerGuard>
  );
}
