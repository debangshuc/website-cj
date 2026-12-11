import type { Metadata } from "next";
import { OwnerGuard } from "@/features/auth/role-guard";
import { ProductFormPage } from "@/features/inventory";

export const metadata: Metadata = {
  title: "Add product",
};

export default function NewProductRoute() {
  return (
    <OwnerGuard>
      <ProductFormPage mode="create" />
    </OwnerGuard>
  );
}
