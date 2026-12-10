import type { Session } from "@supabase/supabase-js";

export type UserRole = "owner" | "staff";

/** `GET /me` payload (06-api-contract.md §6). */
export interface AuthProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  permissions: string[];
}

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

export interface AuthState {
  status: AuthStatus;
  session: Session | null;
  user: AuthProfile | null;
  message: string | null;
}
