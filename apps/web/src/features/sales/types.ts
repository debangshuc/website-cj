/** `GET /sales` shapes and URL state (06-api-contract.md §10). */

export const SALES_STATUSES = ["all", "completed", "void"] as const;
export type SalesStatus = (typeof SALES_STATUSES)[number];

export const SALES_SORTS = ["sold_at_desc", "sold_at_asc", "total_desc", "profit_desc"] as const;
export type SalesSort = (typeof SALES_SORTS)[number];

export const PAGE_SIZES = [10, 25, 50] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 25;

export type SaleStatus = "completed" | "void";

export interface SaleListItem {
  id: string;
  sale_code: string;
  sold_at: string;
  customer_name: string | null;
  customer_phone: string | null;
  items_count: number;
  units_count: number;
  payment_method_name: string;
  total_paise: number;
  /** Owner rows only; absent from Staff responses entirely. */
  gross_profit_paise?: number;
  status: SaleStatus;
  created_by_name: string;
}

export interface SalesSummary {
  sales_count: number;
  units_count: number;
  /** Owner summary only. */
  revenue_paise?: number;
  /** Owner summary only. */
  gross_profit_paise?: number;
}

export interface ListMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface SalesListResponse {
  data: SaleListItem[];
  meta: ListMeta;
  summary: SalesSummary;
}

export interface SalePaymentOption {
  id: string;
  name: string;
  is_active?: boolean;
  /** Owner serialization only; the meta payload is already ordered. */
  sort_order?: number;
}

export interface SaleProductOption {
  id: string;
  name: string;
  sku?: string;
}

export type SaleEntryStockStatus = "in" | "low" | "out" | "archived";

/** Product shape the record-sale picker needs (06-api-contract.md §8). */
export interface SaleEntryProduct extends SaleProductOption {
  selling_price_paise: number;
  stock_quantity: number;
  low_stock_threshold: number;
  stock_status?: SaleEntryStockStatus;
  image_url?: string | null;
  is_active?: boolean;
  /** Owner-only field; absent from Staff responses entirely. */
  purchase_price_paise?: number;
}

/** `POST /sales` payload (06-api-contract.md §10). */
export interface SaleCreateItemInput {
  product_id: string;
  quantity: number;
  unit_price_paise: number;
}

export interface SaleCreateInput {
  client_reference: string;
  sold_at: string;
  payment_method_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  note: string | null;
  items: SaleCreateItemInput[];
}

/** Only the fields the entry screen needs from the created sale. */
export interface CreatedSale {
  id: string;
  sale_code?: string;
  total_paise?: number;
  status?: SaleStatus;
}

/**
 * `GET /sales/{id}` line item (06-api-contract.md §10). Cost and profit are
 * absent from Staff serialization; they are never `null`.
 */
export interface SaleDetailItem {
  id: string;
  product_id: string;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price_paise: number;
  line_total_paise: number;
  /** Owner-only fields. */
  unit_cost_paise?: number;
  line_cost_paise?: number;
  line_profit_paise?: number;
}

/**
 * `GET /sales/{id}` detail (06-api-contract.md §10). Owner responses add the
 * cost/profit totals and margin; Staff responses omit those keys entirely.
 */
export interface SaleDetail {
  id: string;
  sale_code: string;
  client_reference: string;
  sold_at: string;
  status: SaleStatus;
  payment_method_id: string;
  payment_method_name: string;
  customer_name: string | null;
  customer_phone: string | null;
  note: string | null;
  subtotal_paise: number;
  total_paise: number;
  created_by: string | null;
  created_by_name: string;
  created_at: string;
  voided_at: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  void_reason: string | null;
  items: SaleDetailItem[];
  /** Owner-only totals. */
  total_cost_paise?: number;
  gross_profit_paise?: number;
  gross_margin_pct?: number | null;
}

/** URL state for the sales list (`q`, `from`, `to`, `payment`, `status`, `product`, `sort`). */
export interface SalesQuery {
  q: string;
  /** Inclusive IST date, `YYYY-MM-DD`. */
  from: string;
  /** Inclusive IST date, `YYYY-MM-DD`. */
  to: string;
  /** Payment method UUID or `all`. */
  payment: string;
  status: SalesStatus;
  /** Product UUID or `all`. */
  product: string;
  sort: SalesSort;
  page: number;
  size: PageSize;
}
