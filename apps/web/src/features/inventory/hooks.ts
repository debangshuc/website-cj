"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import {
  archiveProduct,
  createProduct,
  getProduct,
  listMetaCategories,
  listOwnerCategories,
  listProducts,
  removeProductImage,
  restoreProduct,
  updateProduct,
  uploadProductImage,
} from "./api";
import type { InventoryQuery, ProductCreateInput, ProductUpdateInput } from "./types";

export const inventoryQueryKeys = {
  /** Shared root so category/stock changes can invalidate every product list. */
  products: ["products"] as const,
  list: (query: InventoryQuery) => ["products", "list", query] as const,
  detail: (id: string) => ["products", "detail", id] as const,
  meta: ["meta"] as const,
  categories: ["categories"] as const,
  dashboard: ["dashboard"] as const,
};

export function useProductList(
  api: ApiClient,
  query: InventoryQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: inventoryQueryKeys.list(query),
    queryFn: () => listProducts(api, query),
    enabled: options.enabled ?? true,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * Category options are role-aware: the Owner gets the full list (including
 * inactive names for archived rows); Staff get active names from `/meta`.
 * A `/meta` failure is non-fatal because callers also merge categories seen in
 * the loaded product rows.
 */
export function useInventoryCategories(
  api: ApiClient,
  isOwner: boolean,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: isOwner ? inventoryQueryKeys.categories : inventoryQueryKeys.meta,
    queryFn: () => (isOwner ? listOwnerCategories(api) : listMetaCategories(api)),
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Detail stays cached briefly so returning from the form is instant. */
export function useProduct(api: ApiClient, id: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: inventoryQueryKeys.detail(id),
    queryFn: () => getProduct(api, id),
    enabled: (options.enabled ?? true) && id.length > 0,
    staleTime: 15_000,
  });
}

/**
 * A product write can affect the list, detail, pickers and dashboard metrics
 * (08-screens/11-system-states.md §7).
 */
export function invalidateProductData(queryClient: QueryClient, id?: string): Promise<void> {
  const tasks = [
    queryClient.invalidateQueries({ queryKey: inventoryQueryKeys.products }),
    queryClient.invalidateQueries({ queryKey: inventoryQueryKeys.dashboard }),
  ];

  if (id) {
    tasks.push(queryClient.invalidateQueries({ queryKey: inventoryQueryKeys.detail(id) }));
  }

  return Promise.all(tasks).then(() => undefined);
}

export function useCreateProduct(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: ProductCreateInput) => createProduct(api, input),
    onSuccess: () => invalidateProductData(queryClient),
  });
}

export function useUpdateProduct(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ProductUpdateInput }) =>
      updateProduct(api, id, input),
    onSuccess: (product) => invalidateProductData(queryClient, product.id),
  });
}

export function useArchiveProduct(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => archiveProduct(api, id),
    onSuccess: (product) => invalidateProductData(queryClient, product.id),
  });
}

export function useRestoreProduct(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => restoreProduct(api, id),
    onSuccess: (product) => invalidateProductData(queryClient, product.id),
  });
}

export function useUploadProductImage(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File | Blob }) =>
      uploadProductImage(api, id, file),
    onSuccess: (product) => invalidateProductData(queryClient, product.id),
  });
}

export function useRemoveProductImage(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => removeProductImage(api, id),
    onSuccess: (_result, id) => invalidateProductData(queryClient, id),
  });
}
