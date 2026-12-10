import { QueryClient } from "@tanstack/react-query";

/**
 * Shared QueryClient factory. `Providers` creates one per browser session and
 * AuthProvider clears it on sign-out or an unrecoverable session error so one
 * user's data cannot flash for the next.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}
