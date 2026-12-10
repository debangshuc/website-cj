import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/app-shell/placeholder-page";
import { WelcomeNotice } from "@/components/app-shell/welcome-notice";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardRoute() {
  return (
    <div className="flex flex-col gap-6">
      <WelcomeNotice />
      <PlaceholderPage
        description="An overview of stock, sales and inventory health will appear here. Owner accounts will also see financial metrics once the dashboard data module lands."
        next="FE-DASH-01 adds the date range, KPI cards, sales chart, low-stock alerts and recent sales."
        title="Dashboard"
      />
    </div>
  );
}
