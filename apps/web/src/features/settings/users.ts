/**
 * Users tab domain types, validation and UI copy
 * (08-screens/10-settings.md §7, 06-api-contract.md §13).
 */

import { ApiError } from "@/lib/api";
import { messageForError } from "./errors";

export type ManagedUserRole = "owner" | "staff";
export type ManagedUserStatus = "invited" | "active" | "inactive";

/** GET /users row. Never contains tokens or password data. */
export interface ManagedUser {
  id: string;
  email: string;
  full_name: string;
  role: ManagedUserRole;
  status: ManagedUserStatus;
  created_at: string;
  last_seen_at: string | null;
}

export interface InviteUserInput {
  email: string;
  full_name: string;
  role: ManagedUserRole;
}

export interface UpdateUserInput {
  role?: ManagedUserRole;
  is_active?: boolean;
}

export const USER_NAME_MIN = 2;
export const USER_NAME_MAX = 120;
export const USER_EMAIL_MAX = 254;
const RESEND_THROTTLE_SECONDS = 60;

/** In-session throttle only; a reload resets the courtesy timer. */
const resendAvailableAtByUser = new Map<string, number>();

export function resendAvailableAtFor(userId: string): number | undefined {
  return resendAvailableAtByUser.get(userId);
}

export function markResendAvailable(
  userId: string,
  availableAt: number = nextResendStamp(),
): number {
  resendAvailableAtByUser.set(userId, availableAt);
  return availableAt;
}

export function clearResendThrottle(): void {
  resendAvailableAtByUser.clear();
}

export const USER_EXISTS_MESSAGE = "A user with this email already exists.";
export const LAST_OWNER_MESSAGE = "At least one active Owner must remain.";
export const SELF_ROLE_MESSAGE = "You cannot change your own role.";
export const SELF_DEACTIVATE_MESSAGE = "You cannot deactivate your own account.";
export const INVITE_NOT_PENDING_MESSAGE = "This invitation is no longer pending.";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ROLE_LABELS: Record<ManagedUserRole, string> = {
  owner: "Owner",
  staff: "Staff",
};

export const STATUS_LABELS: Record<ManagedUserStatus, string> = {
  invited: "Invited",
  active: "Active",
  inactive: "Inactive",
};

export function validateUserName(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed.length < USER_NAME_MIN || trimmed.length > USER_NAME_MAX) {
    return "Enter a full name between 2 and 120 characters.";
  }

  return null;
}

export function validateUserEmail(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return "Enter an email address.";
  }

  if (trimmed.length > USER_EMAIL_MAX) {
    return "Keep the email to 254 characters or fewer.";
  }

  return EMAIL_PATTERN.test(trimmed) ? null : "Enter a valid email address.";
}

export function activeOwnerCount(users: ManagedUser[]): number {
  return users.filter((user) => user.role === "owner" && user.status === "active").length;
}

/** Shared copy for 409s and other user-administration failures. */
export function userActionErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "LAST_OWNER":
        return LAST_OWNER_MESSAGE;
      case "CANNOT_CHANGE_OWN_ROLE":
        return SELF_ROLE_MESSAGE;
      case "INVITE_NOT_PENDING":
        return INVITE_NOT_PENDING_MESSAGE;
      case "USER_EXISTS":
        return USER_EXISTS_MESSAGE;
      default:
        break;
    }
  }

  return messageForError(error);
}

export function nextResendStamp(now: number = Date.now()): number {
  return now + RESEND_THROTTLE_SECONDS * 1000;
}

/** Whole seconds left, or 0 once the window has passed. */
export function resendSecondsRemaining(
  availableAt: number | undefined,
  now: number = Date.now(),
): number {
  if (!availableAt) {
    return 0;
  }

  return Math.max(0, Math.ceil((availableAt - now) / 1000));
}
