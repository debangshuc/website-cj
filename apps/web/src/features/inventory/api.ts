import type { ApiClient } from "@/lib/api";
import type { InventoryQuery, ProductListResponse } from "./types";

const PRODUCTS_PATH = "/products";

export interface InventoryCategoryOption {
  id: string;
  name: string;
  is_active: boolean;
}

interface MetaPayload {
  categories?: Array<{ id: string; name: string }>;
}

/**
 * Staff cannot read `/categories`; `/meta` carries the active names they are
 * allowed to filter by (06-api-contract.md §6, §9).
 */
export async function listMetaCategories(api: ApiClient): Promise<InventoryCategoryOption[]> {
  const meta = await api.request<MetaPayload>("/meta");
  const categories = Array.isArray(meta?.categories) ? meta.categories : [];

  return categories
    .filter((category) => typeof category?.id === "string" && typeof category?.name === "string")
    .map((category) => ({ id: category.id, name: category.name, is_active: true }));
}

/** Owner list includes inactive categories for the archived view. */
export async function listOwnerCategories(api: ApiClient): Promise<InventoryCategoryOption[]> {
  const categories = await api.request<Array<{ id: string; name: string; is_active: boolean }>>(
    "/categories?include_inactive=true",
  );

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    is_active: category.is_active,
  }));
}

function toSearchParams(query: InventoryQuery): URLSearchParams {
  const params = new URLSearchParams();

  if (query.q) {
    params.set("q", query.q);
  }

  if (query.category !== "all") {
    params.set("category", query.category);
  }

  if (query.stock !== "all") {
    params.set("stock", query.stock);
  }

  if (query.sort !== "name_asc") {
    params.set("sort", query.sort);
  }

  params.set("page", String(query.page));
  params.set("page_size", String(query.size));

  if (query.includeArchived || query.stock === "archived") {
    params.set("include_archived", "true");
  }

  return params;
}

/**
 * The list envelope carries `meta` and `summary` beside `data`, so it must not
 * be unwrapped by the shared client.
 */
export function listProducts(api: ApiClient, query: InventoryQuery): Promise<ProductListResponse> {
  return api.request<ProductListResponse>(`${PRODUCTS_PATH}?${toSearchParams(query).toString()}`, {
    returnEnvelope: true,
  });
}
