/** `GET /dashboard` shapes (06-api-contract.md §7, 08-screens/02-dashboard.md). */

export interface DashboardQuery {
  /** Inclusive IST start date, `YYYY-MM-DD`. */
  from: string;
  /** Inclusive IST end date, `YYYY-MM-DD`. */
  to: string;
}

export interface DashboardComparisonRange {
  from: string;
  to: string;
}

export interface DashboardRange {
  from: string;
  to: string;
  /** Always `Asia/Kolkata`; kept in the payload so the UI never assumes a zone. */
  timezone: string;
  comparison?: DashboardComparisonRange | null;
}

export interface DashboardKpis {
  total_products: number;
  available_stock_units: number;
  units_sold: number;
  sales_count: number;
  low_stock_count: number;
  out_of_stock_count: number;
  /** Owner-only fields; absent from Staff responses entirely. */
  revenue_paise?: number;
  cogs_paise?: number;
  gross_profit_paise?: number;
  gross_margin_pct?: number | null;
  inventory_value_paise?: number;
  average_sale_paise?: number;
}

export interface DashboardDeltas {
  revenue_pct?: number | null;
  gross_profit_pct?: number | null;
  units_sold_pct?: number | null;
  sales_count_pct?: number | null;
}

export interface DashboardTrendBucket {
  /** Bucket start date in Asia/Kolkata, `YYYY-MM-DD`. */
  bucket: string;
  /** Owner-only money; absent for Staff. */
  revenue_paise?: number;
  /** Owner-only money; absent for Staff. */
  profit_paise?: number;
  units_sold: number;
  sales_count: number;
}

export interface LowStockItem {
  id: string;
  name: string;
  sku: string;
  image_url: string | null;
  stock_quantity: number;
  low_stock_threshold: number;
  stock_status: "low" | "out";
}

export interface LowStockList {
  total: number;
  items: LowStockItem[];
}

export type DashboardSaleStatus = "completed" | "void";

export interface RecentSale {
  id: string;
  sale_code: string;
  sold_at: string;
  customer_name: string | null;
  items_count: number;
  status: DashboardSaleStatus;
  /** Owner-only; absent from Staff responses. */
  total_paise?: number;
}

export interface BestSeller {
  product_id: string;
  name: string;
  sku: string;
  image_url: string | null;
  units_sold: number;
  /** Owner-only; absent from Staff responses. */
  revenue_paise?: number;
  /** Owner-only; absent from Staff responses. */
  profit_paise?: number;
}

export interface DashboardData {
  range: DashboardRange;
  kpis: DashboardKpis;
  /** Owner-only comparison deltas. */
  deltas?: DashboardDeltas | null;
  sales_trend: DashboardTrendBucket[];
  low_stock: LowStockList;
  recent_sales: RecentSale[];
  best_sellers: BestSeller[];
}

export type ChartGranularity = "day" | "week" | "month";
export type GranularityChoice = "auto" | ChartGranularity;
export type BestSellerMetric = "units" | "revenue";
