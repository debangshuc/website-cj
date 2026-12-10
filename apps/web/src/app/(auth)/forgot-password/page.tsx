import type { Metadata } from "next";
import { ForgotPasswordPage } from "@/features/auth/pages/forgot-password-page";

export const metadata: Metadata = {
  title: "Forgot password",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordRoute() {
  return <ForgotPasswordPage />;
}
