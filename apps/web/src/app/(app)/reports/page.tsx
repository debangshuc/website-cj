import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/app-shell/placeholder-page";
import { OwnerGuard } from "@/features/auth/role-guard";

export const metadata: Metadata = {
  title: "Reports",
};

export default function ReportsRoute() {
  return (
    <OwnerGuard>
      <PlaceholderPage
        description="Financial reports are available to Owner accounts only. Staff are sent to the access-denied page instead."
        next="FE-REP-01 adds revenue, profit and activity reports with the shared date range."
        title="Reports"
      />
    </OwnerGuard>
  );
}
