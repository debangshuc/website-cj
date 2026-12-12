import type { Metadata } from "next";
import { SaleDetailPage } from "@/features/sales";

export const metadata: Metadata = {
  title: "Sale",
};

export default async function SaleDetailRoute({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;

  return <SaleDetailPage saleId={saleId} />;
}
