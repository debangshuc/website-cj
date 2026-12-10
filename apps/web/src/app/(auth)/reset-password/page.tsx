import type { Metadata } from "next";
import { ResetPasswordPage } from "@/features/auth/pages/reset-password-page";

export const metadata: Metadata = {
  title: "Reset password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordRoute() {
  return <ResetPasswordPage />;
}
