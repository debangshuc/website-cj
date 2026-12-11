import type { Metadata } from "next";
import { SaleEntryPage } from "@/features/sales";

export const metadata: Metadata = {
  title: "Record sale",
};

export default function NewSaleRoute() {
  return <SaleEntryPage />;
}
