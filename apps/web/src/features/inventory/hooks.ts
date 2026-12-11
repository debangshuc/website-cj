"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import { listMetaCategories, listOwnerCategories, listProducts } from "./api";
import type { InventoryQuery } from "./types";

export const inventoryQueryKeys = {
  /** Shared root so category/stock changes can invalidate every product list. */
  products: ["products"] as const,
  list: (query: InventoryQuery) => ["products", "list", query] as const,
  meta: ["meta"] as const,
  categories: ["categories"] as const,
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
