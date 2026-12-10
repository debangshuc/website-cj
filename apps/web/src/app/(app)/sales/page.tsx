import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/app-shell/placeholder-page";

export const metadata: Metadata = {
  title: "Sales",
};

export default function SalesRoute() {
  return (
    <PlaceholderPage
      description="Recorded sales, totals and receipt downloads will appear here for both Owner and Staff accounts."
      next="FE-SAL-01 adds the sales list; FE-SAL-02 and FE-SAL-03 add sale entry, detail and void."
      title="Sales"
    />
  );
}
