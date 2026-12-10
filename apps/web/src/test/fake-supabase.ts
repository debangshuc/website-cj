import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { vi } from "vitest";
import type { AuthProfile } from "@/features/auth/types";

export const TEST_EMAIL = "owner@retrochibi.test";

export function createTestUser(overrides: Partial<User> = {}): User {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-08T00:00:00Z",
    email: TEST_EMAIL,
    ...overrides,
  } as User;
}

export function createTestSession(overrides: Partial<Session> = {}): Session {
  return {
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: createTestUser(),
    ...overrides,
  } as Session;
}

export function createTestProfile(overrides: Partial<AuthProfile> = {}): AuthProfile {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: TEST_EMAIL,
    full_name: "Retro Chibi Owner",
    role: "owner",
    is_active: true,
    permissions: [
      "dashboard.view",
      "dashboard.financials",
      "products.view",
      "products.manage",
      "sales.view",
      "sales.create",
    ],
    ...overrides,
  };
}

export interface FakeSupabase {
  client: SupabaseClient;
  auth: {
    getSession: ReturnType<typeof vi.fn>;
    onAuthStateChange: ReturnType<typeof vi.fn>;
    signInWithPassword: ReturnType<typeof vi.fn>;
    signOut: ReturnType<typeof vi.fn>;
    refreshSession: ReturnType<typeof vi.fn>;
    resetPasswordForEmail: ReturnType<typeof vi.fn>;
    updateUser: ReturnType<typeof vi.fn>;
    exchangeCodeForSession: ReturnType<typeof vi.fn>;
    verifyOtp: ReturnType<typeof vi.fn>;
    setSession: ReturnType<typeof vi.fn>;
  };
  setSession(session: Session | null): void;
  getSession(): Session | null;
}

/**
 * Minimal Supabase double for component tests. It deliberately exposes only
 * the auth methods this ticket uses; tests mock the network with MSW.
 */
export function createFakeSupabase(initialSession: Session | null = null): FakeSupabase {
  let session = initialSession;

  const auth = {
    getSession: vi.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: vi.fn(() => ({
      data: { subscription: { unsubscribe: vi.fn() } },
    })),
    signInWithPassword: vi.fn(async () => ({
      data: { session: null, user: null },
      error: { message: "Invalid login credentials", status: 400 },
    })),
    signOut: vi.fn(async () => ({ error: null })),
    refreshSession: vi.fn(async () => ({
      data: { session: null, user: null },
      error: { message: "Refresh token not found" },
    })),
    resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
    updateUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    exchangeCodeForSession: vi.fn(async () => ({
      data: { session: null, user: null },
      error: { message: "Invalid code" },
    })),
    verifyOtp: vi.fn(async () => ({
      data: { session: null, user: null },
      error: { message: "Invalid token" },
    })),
    setSession: vi.fn(async () => ({
      data: { session: null, user: null },
      error: { message: "Invalid session" },
    })),
  };

  return {
    client: { auth } as unknown as SupabaseClient,
    auth,
    setSession(nextSession) {
      session = nextSession;
    },
    getSession() {
      return session;
    },
  };
}
