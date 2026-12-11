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
  adjustProductStock,
  archiveProduct,
  createProduct,
  getProduct,
  listMetaCategories,
  listOwnerCategories,
  listProductMovements,
  listProductSales,
  listProducts,
  removeProductImage,
  restoreProduct,
  stockInProduct,
  updateProduct,
  uploadProductImage,
} from "./api";
import type {
  InventoryQuery,
  ProductCreateInput,
  ProductUpdateInput,
  StockAdjustmentInput,
  StockInInput,
} from "./types";

export const inventoryQueryKeys = {
  /** Shared root so category/stock changes can invalidate every product list. */
  products: ["products"] as const,
  list: (query: InventoryQuery) => ["products", "list", query] as const,
  detail: (id: string) => ["products", "detail", id] as const,
  movements: (id: string, page: number, size: number) =>
    ["products", "movements", id, { page, size }] as const,
  sales: (id: string, page: number, size: number) =>
    ["products", "sales", id, { page, size }] as const,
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

/** Movement history is paginated 25 per page (08-screens/04 §1.4). */
export function useProductMovements(
  api: ApiClient,
  id: string,
  page: number,
  pageSize: number,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: inventoryQueryKeys.movements(id, page, pageSize),
    queryFn: () => listProductMovements(api, id, page, pageSize),
    enabled: (options.enabled ?? true) && id.length > 0,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

/**
 * Product sales history lives under the same `products` root so any product or
 * stock invalidation also refreshes the history tabs.
 */
export function useProductSales(
  api: ApiClient,
  id: string,
  page: number,
  pageSize: number,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: inventoryQueryKeys.sales(id, page, pageSize),
    queryFn: () => listProductSales(api, id, page, pageSize),
    enabled: (options.enabled ?? true) && id.length > 0,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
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

/**
 * Stock writes must refresh the detail, movement history, inventory list and
 * dashboard (08-screens/04 §3–4). Invalidating the shared `products` root does
 * all of those; the dashboard key is invalidated separately.
 */
export function useStockInProduct(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: StockInInput }) =>
      stockInProduct(api, id, input),
    onSuccess: (result) => invalidateProductData(queryClient, result.product.id),
  });
}

export function useAdjustProductStock(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: StockAdjustmentInput }) =>
      adjustProductStock(api, id, input),
    onSuccess: (result) => invalidateProductData(queryClient, result.product.id),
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
