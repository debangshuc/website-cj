import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  createApiClient,
  getApiBaseUrl,
  type ApiRequestOptions,
  type SessionExpiredDetails,
} from "./client";

let sessionExpiredHandler: ((details: SessionExpiredDetails) => void | Promise<void>) | null = null;

/**
 * The AuthProvider registers a handler so any API call can clear the query
 * cache and route to `/login` when the session cannot be refreshed.
 */
export function setApiSessionExpiredHandler(
  handler: ((details: SessionExpiredDetails) => void | Promise<void>) | null,
): void {
  sessionExpiredHandler = handler;
}

export function getApiSessionExpiredHandler(): typeof sessionExpiredHandler {
  return sessionExpiredHandler;
}

const defaultApiClient = createApiClient({
  baseUrl: getApiBaseUrl(),
  getAccessToken: async () => {
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase.auth.getSession();

    if (error) {
      return null;
    }

    return data.session?.access_token ?? null;
  },
  refreshAccessToken: async () => {
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase.auth.refreshSession();

    if (error) {
      return null;
    }

    return data.session?.access_token ?? null;
  },
  onSessionExpired: async (details) => {
    await sessionExpiredHandler?.(details);
  },
});

/** Shared authenticated fetcher used by feature modules. */
export function apiFetch<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  return defaultApiClient.request<T>(path, options);
}

export {
  ApiError,
  createApiClient,
  DEFAULT_API_BASE_URL,
  getApiBaseUrl,
  type ApiClient,
  type ApiClientOptions,
  type ApiRequestOptions,
  type SessionExpiredDetails,
  type SessionExpiredReason,
} from "./client";
