/** `GET /products` shapes (06-api-contract.md §8). */

export const STOCK_FILTERS = ["all", "in", "low", "out", "archived"] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];

export const PRODUCT_SORTS = [
  "name_asc",
  "name_desc",
  "stock_asc",
  "stock_desc",
  "price_asc",
  "price_desc",
  "updated_desc",
] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const PAGE_SIZES = [10, 25, 50] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 25;

export type StockStatus = "in" | "low" | "out" | "archived";

export interface ProductCategoryRef {
  id: string;
  name: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  category: ProductCategoryRef | null;
  selling_price_paise: number;
  stock_quantity: number;
  low_stock_threshold: number;
  stock_status: StockStatus;
  image_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  /** Owner-only fields are absent from Staff responses entirely. */
  purchase_price_paise?: number;
  inventory_value_paise?: number;
  profit_margin_pct?: number | null;
}

export interface InventorySummary {
  total_products: number;
  in_stock: number;
  low_stock: number;
  out_of_stock: number;
  /** Owner summary only. */
  inventory_value_paise?: number;
}

export interface ListMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface ProductListResponse {
  data: Product[];
  meta: ListMeta;
  summary: InventorySummary;
}

/** `GET /products/{id}` uses the same item shape as the list. */
export type ProductDetail = Product;

/** `POST /products` payload (06-api-contract.md §8). */
export interface ProductCreateInput {
  name: string;
  sku: string;
  description: string | null;
  category_id: string;
  purchase_price_paise: number;
  selling_price_paise: number;
  low_stock_threshold: number;
  opening_stock: number;
  opening_note?: string | null;
}

/** `PATCH /products/{id}` payload; `expected_updated_at` guards conflicts. */
export interface ProductUpdateInput {
  name: string;
  sku: string;
  description: string | null;
  category_id: string;
  purchase_price_paise: number;
  selling_price_paise: number;
  low_stock_threshold: number;
  expected_updated_at: string;
}

export interface SkuSuggestion {
  sku: string;
}

/** `GET /products/{id}/movements` (06-api-contract.md §8). */
export const MOVEMENT_TYPES = ["stock_in", "sale", "void", "adjustment"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const ADJUSTMENT_REASONS = [
  "damage",
  "count_correction",
  "customer_return",
  "sample",
  "other",
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export interface StockMovement {
  id: string;
  movement_type: MovementType;
  quantity_delta: number;
  balance_after: number;
  /** Owner-only field; absent from Staff responses entirely. */
  unit_cost_paise?: number | null;
  reason: AdjustmentReason | null;
  note: string | null;
  sale_id: string | null;
  sale_code: string | null;
  created_by_name: string;
  created_at: string;
}

export interface StockMovementListResponse {
  data: StockMovement[];
  meta: ListMeta;
}

export interface StockInInput {
  quantity: number;
  unit_cost_paise: number;
  note?: string | null;
}

export interface StockAdjustmentInput {
  quantity_delta: number;
  reason: AdjustmentReason;
  note?: string | null;
}

/** `POST /products/{id}/stock-in` and `/adjustments` response. */
export interface StockMutationResponse {
  product: Product;
  movement: StockMovement;
}

/**
 * Product sales history line. The API contract names the endpoint but not the
 * exact item shape (06-api-contract.md §8); this matches the sale item
 * snapshots in §10 so BE-SAL-02 can implement it without a second round trip.
 * Cost and profit are absent for Staff.
 */
export type SaleLineStatus = "completed" | "void";

export interface ProductSaleLine {
  id: string;
  sale_id: string;
  sale_code: string;
  sold_at: string;
  quantity: number;
  unit_price_paise: number;
  line_total_paise: number;
  status: SaleLineStatus;
  unit_cost_paise?: number;
  line_cost_paise?: number;
  line_profit_paise?: number;
}

export interface ProductSalesListResponse {
  data: ProductSaleLine[];
  meta: ListMeta;
}

/** URL state for the inventory list (`q`, `category`, `stock`, `sort`, `page`, `size`). */
export interface InventoryQuery {
  q: string;
  /** Category UUID or `all`. */
  category: string;
  stock: StockFilter;
  sort: ProductSort;
  page: number;
  size: PageSize;
  /** Owner-only "Show archived" switch. Archived-only uses `stock=archived`. */
  includeArchived: boolean;
}
