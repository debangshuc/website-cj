import type { ApiClient } from "@/lib/api";
import type { InviteUserInput, ManagedUser, UpdateUserInput } from "./users";

const USERS_PATH = "/users";

function userPath(id: string): string {
  return `${USERS_PATH}/${encodeURIComponent(id)}`;
}

/** Owner-only list. Inactive and invited rows stay visible for attribution. */
export function listUsers(api: ApiClient): Promise<ManagedUser[]> {
  return api.request<ManagedUser[]>(USERS_PATH);
}

export function inviteUser(api: ApiClient, input: InviteUserInput): Promise<ManagedUser> {
  return api.request<ManagedUser>(`${USERS_PATH}/invite`, {
    method: "POST",
    body: input,
  });
}

export function updateUser(
  api: ApiClient,
  id: string,
  input: UpdateUserInput,
): Promise<ManagedUser> {
  return api.request<ManagedUser>(userPath(id), {
    method: "PATCH",
    body: input,
  });
}

export function resendInvite(api: ApiClient, id: string): Promise<ManagedUser> {
  return api.request<ManagedUser>(`${userPath(id)}/resend-invite`, { method: "POST" });
}
