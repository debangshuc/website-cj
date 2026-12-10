import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isDesignSystemEnabled } from "@/lib/design-system";
import { DesignSystemGallery } from "./design-system-gallery";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

/**
 * Hidden visual-QA route. In production it resolves to the 404 page; the proxy
 * also requires a signed-in session everywhere the app is configured.
 */
export default function DesignSystemPage() {
  if (!isDesignSystemEnabled()) {
    notFound();
  }

  return <DesignSystemGallery />;
}
