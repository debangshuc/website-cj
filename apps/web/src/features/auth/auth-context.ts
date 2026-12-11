"use client";

import { createContext } from "react";
import type { ApiClient } from "@/lib/api";
import type { AuthProfile, AuthState } from "./types";

export interface AuthContextValue extends AuthState {
  /** Shared authenticated client; feature modules never build their own tokens. */
  api: ApiClient;
  signIn(email: string, password: string): Promise<AuthProfile>;
  signOut(): Promise<void>;
  retry(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  acceptInvite(fullName: string, password: string): Promise<void>;
  ensureRecoverySession(): Promise<boolean>;
  hasPermission(permission: string): boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
