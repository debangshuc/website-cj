"use client";

import { useQueryClient } from "@tanstack/react-query";
import type { EmailOtpType, Session, SupabaseClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, createApiClient, getApiBaseUrl, setApiSessionExpiredHandler } from "@/lib/api";
import { buildLoginPath, sanitizeReturnTo } from "@/lib/auth/return-to";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  AUTH_MESSAGES,
  AuthFlowError,
  mapGeneralAuthError,
  mapInviteError,
  mapPasswordError,
  mapSignInError,
} from "./auth-errors";
import { AuthContext, type AuthContextValue } from "./auth-context";
import type { AuthProfile, AuthState } from "./types";

const INITIAL_STATE: AuthState = {
  status: "loading",
  session: null,
  user: null,
  message: null,
};

const SESSION_ERROR_CODES = new Set([
  "TOKEN_EXPIRED",
  "TOKEN_INVALID",
  "UNAUTHENTICATED",
  "ACCOUNT_INACTIVE",
  "PROFILE_MISSING",
]);

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : AUTH_MESSAGES.generic;
}

/**
 * Parallel API calls can all fail their single refresh at once. One sign-out
 * and redirect is enough; the flag resets after the local session is cleared.
 */
let sessionExpiryInFlight = false;

/**
 * Guards the async session bootstrap from overwriting a newer sign-in or
 * sign-out. There is one AuthProvider per app, so a module counter is enough.
 */
let authRequestVersion = 0;

function beginAuthRequest(): number {
  authRequestVersion += 1;
  return authRequestVersion;
}

function invalidateAuthRequests(): void {
  authRequestVersion += 1;
}

function isCurrentAuthRequest(version: number): boolean {
  return authRequestVersion === version;
}

export interface AuthProviderProps {
  children: ReactNode;
  /** Injection point for tests; production resolves the cookie-based client lazily. */
  client?: SupabaseClient;
  apiBaseUrl?: string;
}

export function AuthProvider({ children, client, apiBaseUrl }: AuthProviderProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>(INITIAL_STATE);

  const resolveClient = useCallback((): SupabaseClient => {
    return client ?? getSupabaseBrowserClient();
  }, [client]);

  const clearLocalSession = useCallback(async (): Promise<void> => {
    try {
      await resolveClient().auth.signOut({ scope: "local" });
    } catch {
      // The local session is cleared below even when the revoke request fails.
    }

    queryClient.clear();
  }, [queryClient, resolveClient]);

  const handleSessionExpired = useCallback(
    async (details: { reason: "expired" | "inactive" | "profile-missing" }) => {
      if (sessionExpiryInFlight) {
        return;
      }

      sessionExpiryInFlight = true;
      invalidateAuthRequests();

      try {
        await clearLocalSession();
      } finally {
        sessionExpiryInFlight = false;
      }

      const message =
        details.reason === "inactive" ? AUTH_MESSAGES.inactive : AUTH_MESSAGES.session;

      setState({
        status: "unauthenticated",
        session: null,
        user: null,
        message,
      });

      if (typeof window === "undefined") {
        return;
      }

      const pathname = window.location.pathname;
      const currentPath = `${pathname}${window.location.search}`;
      const returnTo = pathname === "/login" ? null : sanitizeReturnTo(currentPath);

      router.replace(buildLoginPath(returnTo, details.reason));
    },
    [clearLocalSession, router],
  );

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: apiBaseUrl ?? getApiBaseUrl(),
        getAccessToken: async () => {
          const { data, error } = await resolveClient().auth.getSession();

          if (error) {
            return null;
          }

          return data.session?.access_token ?? null;
        },
        refreshAccessToken: async () => {
          const { data, error } = await resolveClient().auth.refreshSession();

          if (error) {
            return null;
          }

          return data.session?.access_token ?? null;
        },
        onSessionExpired: handleSessionExpired,
      }),
    [apiBaseUrl, handleSessionExpired, resolveClient],
  );

  const loadProfile = useCallback(async () => {
    const version = beginAuthRequest();
    const isCurrent = () => isCurrentAuthRequest(version);
    let session: Session | null = null;

    try {
      const { data, error } = await resolveClient().auth.getSession();

      if (error) {
        throw error;
      }

      session = data.session;
    } catch {
      if (!isCurrent()) {
        return;
      }

      setState({
        status: "error",
        session: null,
        user: null,
        message: AUTH_MESSAGES.notConfigured,
      });
      return;
    }

    if (!isCurrent()) {
      return;
    }

    if (!session) {
      setState({
        status: "unauthenticated",
        session: null,
        user: null,
        message: null,
      });
      return;
    }

    try {
      const user = await api.request<AuthProfile>("/me");

      if (!isCurrent()) {
        return;
      }

      setState({
        status: "authenticated",
        session,
        user,
        message: null,
      });
    } catch (error) {
      if (!isCurrent()) {
        return;
      }

      if (error instanceof ApiError && SESSION_ERROR_CODES.has(error.code)) {
        if (error.code === "PROFILE_MISSING") {
          await clearLocalSession();
        }

        setState({
          status: "unauthenticated",
          session: null,
          user: null,
          message:
            error.code === "ACCOUNT_INACTIVE" ? AUTH_MESSAGES.inactive : AUTH_MESSAGES.session,
        });
        return;
      }

      setState({
        status: "error",
        session,
        user: null,
        message:
          error instanceof ApiError && error.code === "NETWORK_ERROR"
            ? AUTH_MESSAGES.network
            : errorMessage(error),
      });
    }
  }, [api, clearLocalSession, resolveClient]);

  const retry = useCallback(async () => {
    setState((previous) => ({ ...previous, status: "loading", message: null }));
    await loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    let cancelled = false;

    // Session bootstrap is asynchronous; deferring the call keeps the effect
    // body free of a synchronous render cascade.
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadProfile();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [loadProfile]);

  useEffect(() => {
    setApiSessionExpiredHandler(handleSessionExpired);
    return () => setApiSessionExpiredHandler(null);
  }, [handleSessionExpired]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    try {
      const { data } = resolveClient().auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") {
          queryClient.clear();
          setState({
            status: "unauthenticated",
            session: null,
            user: null,
            message: null,
          });
        }
      });

      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      // Configuration failures are surfaced by `loadProfile`.
    }

    return () => unsubscribe?.();
  }, [queryClient, resolveClient]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthProfile> => {
      invalidateAuthRequests();
      const supabase = resolveClient();
      let result: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>;

      try {
        result = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
      } catch {
        throw new AuthFlowError("NETWORK", AUTH_MESSAGES.network);
      }

      if (result.error) {
        throw mapSignInError(result.error);
      }

      if (!result.data.session) {
        throw new AuthFlowError("INVALID_CREDENTIALS", AUTH_MESSAGES.invalidCredentials);
      }

      try {
        const user = await api.request<AuthProfile>("/me", {
          handleSessionExpiry: false,
        });

        setState({
          status: "authenticated",
          session: result.data.session,
          user,
          message: null,
        });

        return user;
      } catch (error) {
        await clearLocalSession();
        setState({
          status: "unauthenticated",
          session: null,
          user: null,
          message: null,
        });

        if (error instanceof ApiError && error.code === "ACCOUNT_INACTIVE") {
          throw new AuthFlowError("INACTIVE", AUTH_MESSAGES.inactive);
        }

        if (error instanceof ApiError && error.code === "NETWORK_ERROR") {
          throw new AuthFlowError("NETWORK", AUTH_MESSAGES.network);
        }

        if (error instanceof ApiError && error.status === 401) {
          throw new AuthFlowError("SESSION", AUTH_MESSAGES.session);
        }

        throw new AuthFlowError("UNKNOWN", AUTH_MESSAGES.generic);
      }
    },
    [api, clearLocalSession, resolveClient],
  );

  const signOut = useCallback(async () => {
    invalidateAuthRequests();
    await clearLocalSession();
    setState({
      status: "unauthenticated",
      session: null,
      user: null,
      message: null,
    });
  }, [clearLocalSession]);

  const requestPasswordReset = useCallback(
    async (email: string) => {
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error } = await resolveClient().auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });

      if (error) {
        throw mapGeneralAuthError(error);
      }
    },
    [resolveClient],
  );

  const updatePassword = useCallback(
    async (password: string) => {
      const { error } = await resolveClient().auth.updateUser({ password });

      if (error) {
        throw mapPasswordError(error);
      }
    },
    [resolveClient],
  );

  const acceptInvite = useCallback(
    async (fullName: string, password: string) => {
      const { error } = await resolveClient().auth.updateUser({
        password,
        data: { full_name: fullName.trim() },
      });

      if (error) {
        throw mapInviteError(error);
      }

      // The profile name is part of the identity contract. Password acceptance
      // must not fail if this best-effort sync cannot reach the API.
      try {
        await api.request<AuthProfile>("/me", {
          method: "PATCH",
          body: { full_name: fullName.trim() },
          handleSessionExpiry: false,
        });
      } catch {
        // The user can correct the name in Settings once the app shell lands.
      }
    },
    [api, resolveClient],
  );

  const ensureRecoverySession = useCallback(async (): Promise<boolean> => {
    const supabase = resolveClient();

    const readSession = async (): Promise<Session | null> => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    };

    if (await readSession()) {
      return true;
    }

    if (typeof window === "undefined") {
      return false;
    }

    const currentUrl = new URL(window.location.href);
    let exchanged = false;

    try {
      const code = currentUrl.searchParams.get("code");

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        exchanged = !error;
      }

      if (!exchanged) {
        const tokenHash = currentUrl.searchParams.get("token_hash");
        const type = currentUrl.searchParams.get("type");

        if (tokenHash && type) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as EmailOtpType,
          });
          exchanged = !error;
        }
      }

      if (!exchanged && currentUrl.hash.length > 1) {
        const hash = new URLSearchParams(currentUrl.hash.slice(1));
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          exchanged = !error;
        }
      }
    } catch {
      return false;
    }

    const session = await readSession();

    if (session && exchanged) {
      window.history.replaceState({}, "", currentUrl.pathname);
    }

    return Boolean(session);
  }, [resolveClient]);

  const hasPermission = useCallback(
    (permission: string) => state.user?.permissions.includes(permission) ?? false,
    [state.user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      api,
      signIn,
      signOut,
      retry,
      requestPasswordReset,
      updatePassword,
      acceptInvite,
      ensureRecoverySession,
      hasPermission,
    }),
    [
      api,
      state,
      signIn,
      signOut,
      retry,
      requestPasswordReset,
      updatePassword,
      acceptInvite,
      ensureRecoverySession,
      hasPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
