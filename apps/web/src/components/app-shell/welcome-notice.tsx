"use client";

import { AuthAlert } from "@/features/auth/components/auth-alert";
import { useWindowSearch } from "@/lib/use-window-search";

/**
 * Carries the FND-06 invite success message onto the Dashboard. It reads the
 * URL only; no API call and no business data.
 */
export function WelcomeNotice() {
  const search = useWindowSearch();
  const welcomed = new URLSearchParams(search).get("welcome") === "1";

  if (!welcomed) {
    return null;
  }

  return <AuthAlert tone="success">Welcome to Retro Chibi Inventory.</AuthAlert>;
}
