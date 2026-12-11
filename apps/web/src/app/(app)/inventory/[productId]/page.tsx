import type { Metadata } from "next";
import { ProductDetailPage } from "@/features/inventory";

export const metadata: Metadata = {
  title: "Product",
};

export default async function ProductDetailRoute({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = await params;

  return <ProductDetailPage productId={productId} />;
}
