import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/app-shell/placeholder-page";

export const metadata: Metadata = {
  title: "Inventory",
};

export default function InventoryRoute() {
  return (
    <PlaceholderPage
      description="The product list, stock status, search and filters will appear here for both Owner and Staff accounts."
      next="FE-INV-01 adds the searchable, filterable inventory table with role-aware columns and mobile cards."
      title="Inventory"
    />
  );
}
