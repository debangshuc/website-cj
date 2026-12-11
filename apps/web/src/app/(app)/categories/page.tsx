import type { Metadata } from "next";
import { OwnerGuard } from "@/features/auth/role-guard";
import { CategoriesPage } from "@/features/categories";

export const metadata: Metadata = {
  title: "Categories",
};

export default function CategoriesRoute() {
  return (
    <OwnerGuard>
      <CategoriesPage />
    </OwnerGuard>
  );
}
