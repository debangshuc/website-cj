import type { Metadata } from "next";
import { InvitePage } from "@/features/auth/pages/invite-page";

export const metadata: Metadata = {
  title: "Accept invite",
  robots: { index: false, follow: false },
};

export default function InviteRoute() {
  return <InvitePage />;
}
