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
}

export interface SaleProductOption {
  id: string;
  name: string;
  sku?: string;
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
