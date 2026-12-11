"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import { inviteUser, listUsers, resendInvite, updateUser } from "./users-api";
import type { InviteUserInput, ManagedUser, UpdateUserInput } from "./users";

export const usersKeys = {
  list: ["users"] as const,
};

function replaceUser(queryClient: QueryClient, updated: ManagedUser): void {
  queryClient.setQueryData<ManagedUser[]>(usersKeys.list, (current) =>
    current ? current.map((user) => (user.id === updated.id ? updated : user)) : current,
  );
}

export function useUsers(api: ApiClient) {
  return useQuery({
    queryKey: usersKeys.list,
    queryFn: () => listUsers(api),
    staleTime: 30_000,
  });
}

export function useInviteUser(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: InviteUserInput) => inviteUser(api, input),
    onSuccess: (created) => {
      queryClient.setQueryData<ManagedUser[]>(usersKeys.list, (current) =>
        current ? [...current.filter((user) => user.id !== created.id), created] : [created],
      );
    },
  });
}

export function useUpdateUser(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateUserInput }) =>
      updateUser(api, id, input),
    onSuccess: (updated) => replaceUser(queryClient, updated),
  });
}

export function useResendInvite(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => resendInvite(api, id),
    onSuccess: (updated) => replaceUser(queryClient, updated),
  });
}
