import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/app-shell/placeholder-page";
import { OwnerGuard } from "@/features/auth/role-guard";

export const metadata: Metadata = {
  title: "Categories",
};

export default function CategoriesRoute() {
  return (
    <OwnerGuard>
      <PlaceholderPage
        description="Category management is available to Owner accounts only. Staff are sent to the access-denied page instead."
        next="FE-CAT-01 adds the category table, create/edit dialog and deactivate/reactivate confirmations."
        title="Categories"
      />
    </OwnerGuard>
  );
}
