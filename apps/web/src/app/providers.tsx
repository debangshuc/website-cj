"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { AuthProvider } from "@/features/auth/auth-provider";
import { createQueryClient } from "@/lib/query";

/**
 * Global client providers. The query client is created once per browser
 * session; AuthProvider clears it on sign-out and failed refresh so one user's
 * data cannot flash for the next.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createQueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
}
