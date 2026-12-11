import type { Metadata } from "next";
import { InventoryListPage } from "@/features/inventory";

export const metadata: Metadata = {
  title: "Inventory",
};

export default function InventoryRoute() {
  return <InventoryListPage />;
}
