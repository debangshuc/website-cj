import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReactElement } from "react";
import { AuthProvider } from "@/features/auth/auth-provider";
import { getApiBaseUrl } from "@/lib/api";

export const TEST_API_BASE_URL = getApiBaseUrl();

export function renderWithAuth(
  ui: ReactElement,
  { client, apiBaseUrl = TEST_API_BASE_URL }: { client: SupabaseClient; apiBaseUrl?: string },
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider apiBaseUrl={apiBaseUrl} client={client}>
        {ui}
      </AuthProvider>
    </QueryClientProvider>,
  );

  return { ...result, queryClient };
}
