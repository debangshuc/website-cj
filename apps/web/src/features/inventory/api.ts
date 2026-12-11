import type { ApiClient } from "@/lib/api";
import type {
  InventoryQuery,
  Product,
  ProductCreateInput,
  ProductListResponse,
  ProductSalesListResponse,
  ProductUpdateInput,
  SkuSuggestion,
  StockAdjustmentInput,
  StockInInput,
  StockMovementListResponse,
  StockMutationResponse,
} from "./types";

const PRODUCTS_PATH = "/products";

function productPath(id: string): string {
  return `${PRODUCTS_PATH}/${encodeURIComponent(id)}`;
}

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

/** Detail is reachable for archived products too (06-api-contract.md §8). */
export function getProduct(api: ApiClient, id: string): Promise<Product> {
  return api.request<Product>(productPath(id));
}

export function createProduct(api: ApiClient, input: ProductCreateInput): Promise<Product> {
  return api.request<Product>(PRODUCTS_PATH, { method: "POST", body: input });
}

export function updateProduct(
  api: ApiClient,
  id: string,
  input: ProductUpdateInput,
): Promise<Product> {
  return api.request<Product>(productPath(id), { method: "PATCH", body: input });
}

export function archiveProduct(api: ApiClient, id: string): Promise<Product> {
  return api.request<Product>(`${productPath(id)}/archive`, { method: "POST" });
}

export function restoreProduct(api: ApiClient, id: string): Promise<Product> {
  return api.request<Product>(`${productPath(id)}/restore`, { method: "POST" });
}

export function fetchSkuSuggestion(api: ApiClient): Promise<SkuSuggestion> {
  return api.request<SkuSuggestion>(`${PRODUCTS_PATH}/sku-suggestion`);
}

/** `multipart/form-data`; the shared client leaves the boundary to the browser. */
export function uploadProductImage(
  api: ApiClient,
  id: string,
  file: File | Blob,
): Promise<Product> {
  const body = new FormData();
  body.append("file", file, file instanceof File ? file.name : "product.webp");

  return api.request<Product>(`${productPath(id)}/image`, { method: "POST", body });
}

export async function removeProductImage(api: ApiClient, id: string): Promise<void> {
  await api.request<void>(`${productPath(id)}/image`, { method: "DELETE" });
}

function historyParams(page: number, pageSize: number): URLSearchParams {
  return new URLSearchParams({ page: String(page), page_size: String(pageSize) });
}

/** Owner-only. The server also guards the role. */
export function stockInProduct(
  api: ApiClient,
  id: string,
  input: StockInInput,
): Promise<StockMutationResponse> {
  return api.request<StockMutationResponse>(`${productPath(id)}/stock-in`, {
    method: "POST",
    body: input,
  });
}

/** Owner + Staff. The server returns a redacted product for Staff. */
export function adjustProductStock(
  api: ApiClient,
  id: string,
  input: StockAdjustmentInput,
): Promise<StockMutationResponse> {
  return api.request<StockMutationResponse>(`${productPath(id)}/adjustments`, {
    method: "POST",
    body: input,
  });
}

/** The envelope carries `meta` beside `data`, so it must not be unwrapped. */
export function listProductMovements(
  api: ApiClient,
  id: string,
  page: number,
  pageSize: number,
): Promise<StockMovementListResponse> {
  const query = historyParams(page, pageSize).toString();

  return api.request<StockMovementListResponse>(`${productPath(id)}/movements?${query}`, {
    returnEnvelope: true,
  });
}

/** Product sales history; role-aware cost fields and pagination. */
export function listProductSales(
  api: ApiClient,
  id: string,
  page: number,
  pageSize: number,
): Promise<ProductSalesListResponse> {
  const query = historyParams(page, pageSize).toString();

  return api.request<ProductSalesListResponse>(`${productPath(id)}/sales?${query}`, {
    returnEnvelope: true,
  });
}
