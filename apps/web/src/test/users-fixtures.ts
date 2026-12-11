import type { ManagedUser } from "@/features/settings/users";

/** Stable users payload; the owner id matches the test auth profile. */
export const BASE_USERS: ManagedUser[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    email: "owner@retrochibi.test",
    full_name: "Retro Chibi Owner",
    role: "owner",
    status: "active",
    created_at: "2026-01-02T09:00:00Z",
    last_seen_at: "2026-12-11T09:15:00Z",
  },
  {
    id: "user-staff",
    email: "asha@retrochibi.test",
    full_name: "Asha Staff",
    role: "staff",
    status: "active",
    created_at: "2026-02-10T09:00:00Z",
    last_seen_at: "2026-12-10T14:20:00Z",
  },
  {
    id: "user-invited",
    email: "ravi@retrochibi.test",
    full_name: "Ravi Invited",
    role: "staff",
    status: "invited",
    created_at: "2026-12-08T09:00:00Z",
    last_seen_at: null,
  },
  {
    id: "user-inactive",
    email: "mira@retrochibi.test",
    full_name: "Mira Inactive",
    role: "staff",
    status: "inactive",
    created_at: "2026-03-05T09:00:00Z",
    last_seen_at: "2026-09-01T10:00:00Z",
  },
];

export function cloneUsers(overrides: ManagedUser[] = BASE_USERS): ManagedUser[] {
  return structuredClone(overrides);
}
