"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import {
  createCategory,
  deactivateCategory,
  listCategories,
  reactivateCategory,
  updateCategory,
} from "./api";
import type { CategoryInput } from "./types";

export const categoryQueryKeys = {
  list: ["categories"] as const,
  meta: ["meta"] as const,
  products: ["products"] as const,
};

/**
 * A category change affects pickers, product rows and any cached product list
 * (08-screens/11-system-states.md §7).
 */
export function invalidateCategoryData(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: categoryQueryKeys.list }),
    queryClient.invalidateQueries({ queryKey: categoryQueryKeys.meta }),
    queryClient.invalidateQueries({ queryKey: categoryQueryKeys.products }),
  ]).then(() => undefined);
}

export function useCategories(api: ApiClient) {
  return useQuery({
    queryKey: categoryQueryKeys.list,
    queryFn: () => listCategories(api),
    staleTime: 30_000,
  });
}

export function useCreateCategory(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CategoryInput) => createCategory(api, input),
    onSuccess: () => invalidateCategoryData(queryClient),
  });
}

export function useUpdateCategory(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CategoryInput }) =>
      updateCategory(api, id, input),
    onSuccess: () => invalidateCategoryData(queryClient),
  });
}

export function useDeactivateCategory(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deactivateCategory(api, id),
    onSuccess: () => invalidateCategoryData(queryClient),
  });
}

export function useReactivateCategory(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => reactivateCategory(api, id),
    onSuccess: () => invalidateCategoryData(queryClient),
  });
}
