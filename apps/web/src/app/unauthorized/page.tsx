import type { Metadata } from "next";
import { UnauthorizedPage } from "@/features/auth/pages/unauthorized-page";

export const metadata: Metadata = {
  title: "Access denied",
  robots: { index: false, follow: false },
};

export default function UnauthorizedRoute() {
  return <UnauthorizedPage />;
}
