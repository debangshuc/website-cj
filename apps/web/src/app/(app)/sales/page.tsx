import type { Metadata } from "next";
import { SalesListPage } from "@/features/sales";

export const metadata: Metadata = {
  title: "Sales",
};

export default function SalesRoute() {
  return <SalesListPage />;
}
