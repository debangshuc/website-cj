"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "./config";

let browserClient: SupabaseClient | null = null;

/**
 * Cookie-based Supabase client for Client Components.
 *
 * The client is created lazily so server rendering and builds never require
 * local credentials. `@supabase/ssr` stores the session in cookies, which the
 * proxy refreshes and other modules can read from the server.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (!browserClient) {
    const { url, anonKey } = getSupabasePublicConfig();
    browserClient = createBrowserClient(url, anonKey);
  }

  return browserClient;
}

/** Test-only reset; keeps a fake client from leaking between test modules. */
export function resetSupabaseBrowserClient(): void {
  browserClient = null;
}
