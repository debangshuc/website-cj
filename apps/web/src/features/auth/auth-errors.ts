export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "RATE_LIMITED"
  | "NETWORK"
  | "INACTIVE"
  | "INVITE_INVALID"
  | "WEAK_PASSWORD"
  | "SESSION"
  | "UNKNOWN";

export const AUTH_MESSAGES = {
  invalidCredentials: "Email or password is incorrect.",
  rateLimited: "Too many attempts. Try again in a few minutes.",
  network: "Could not reach the server. Check your connection and try again.",
  inactive: "This account has been deactivated. Contact the owner.",
  inviteInvalid: "This invite is no longer valid. Ask the owner to resend it.",
  inviteUsed: "This invite has already been used. Sign in instead.",
  weakPassword: "Choose a password with at least 8 characters.",
  session: "Your session expired. Sign in again.",
  generic: "Something went wrong. Try again.",
  notConfigured: "Authentication is not configured for this environment.",
} as const;

export class AuthFlowError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.name = "AuthFlowError";
    this.code = code;
  }
}

interface SupabaseErrorLike {
  message?: string;
  status?: number;
  code?: string;
}

function textOf(error: SupabaseErrorLike | null | undefined): string {
  return `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
}

export function isRateLimitError(error: SupabaseErrorLike | null | undefined): boolean {
  const text = textOf(error);
  return error?.status === 429 || text.includes("rate limit") || text.includes("too many");
}

export function isNetworkAuthError(error: SupabaseErrorLike | null | undefined): boolean {
  const text = textOf(error);
  return (
    text.includes("failed to fetch") ||
    text.includes("network") ||
    text.includes("fetch failed") ||
    text.includes("load failed")
  );
}

export function mapSignInError(error: SupabaseErrorLike | null | undefined): AuthFlowError {
  if (isRateLimitError(error)) {
    return new AuthFlowError("RATE_LIMITED", AUTH_MESSAGES.rateLimited);
  }

  if (isNetworkAuthError(error)) {
    return new AuthFlowError("NETWORK", AUTH_MESSAGES.network);
  }

  // Supabase deliberately returns the same invalid-credentials error for an
  // unknown email and a wrong password. Never surface anything more specific.
  return new AuthFlowError("INVALID_CREDENTIALS", AUTH_MESSAGES.invalidCredentials);
}

export function mapGeneralAuthError(error: SupabaseErrorLike | null | undefined): AuthFlowError {
  if (isRateLimitError(error)) {
    return new AuthFlowError("RATE_LIMITED", AUTH_MESSAGES.rateLimited);
  }

  if (isNetworkAuthError(error)) {
    return new AuthFlowError("NETWORK", AUTH_MESSAGES.network);
  }

  return new AuthFlowError("UNKNOWN", AUTH_MESSAGES.generic);
}

export function mapPasswordError(error: SupabaseErrorLike | null | undefined): AuthFlowError {
  const text = textOf(error);

  if (text.includes("password") && (text.includes("weak") || text.includes("short"))) {
    return new AuthFlowError("WEAK_PASSWORD", AUTH_MESSAGES.weakPassword);
  }

  if (isRateLimitError(error)) {
    return new AuthFlowError("RATE_LIMITED", AUTH_MESSAGES.rateLimited);
  }

  if (isNetworkAuthError(error)) {
    return new AuthFlowError("NETWORK", AUTH_MESSAGES.network);
  }

  return new AuthFlowError("WEAK_PASSWORD", AUTH_MESSAGES.weakPassword);
}

export function mapInviteError(error: SupabaseErrorLike | null | undefined): AuthFlowError {
  const text = textOf(error);

  if (text.includes("banned") || text.includes("deactivated")) {
    return new AuthFlowError("INACTIVE", AUTH_MESSAGES.inactive);
  }

  if (text.includes("already") || text.includes("used")) {
    return new AuthFlowError("INVITE_INVALID", AUTH_MESSAGES.inviteUsed);
  }

  if (text.includes("expired") || text.includes("invalid") || text.includes("token")) {
    return new AuthFlowError("INVITE_INVALID", AUTH_MESSAGES.inviteInvalid);
  }

  if (isRateLimitError(error)) {
    return new AuthFlowError("RATE_LIMITED", AUTH_MESSAGES.rateLimited);
  }

  if (isNetworkAuthError(error)) {
    return new AuthFlowError("NETWORK", AUTH_MESSAGES.network);
  }

  return new AuthFlowError("INVITE_INVALID", AUTH_MESSAGES.inviteInvalid);
}
