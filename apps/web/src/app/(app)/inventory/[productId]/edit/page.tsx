import type { Metadata } from "next";
import { OwnerGuard } from "@/features/auth/role-guard";
import { ProductFormPage } from "@/features/inventory";

export const metadata: Metadata = {
  title: "Edit product",
};

export default async function EditProductRoute({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = await params;

  return (
    <OwnerGuard>
      <ProductFormPage mode="edit" productId={productId} />
    </OwnerGuard>
  );
}
