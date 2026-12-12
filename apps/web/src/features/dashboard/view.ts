import type {
  DashboardData,
  DashboardRange,
  DashboardSaleStatus,
  DashboardTrendBucket,
  LowStockItem,
} from "./types";

export interface DashboardCounts {
  products: number;
  unitsInStock: number;
  lowStock: number;
  outOfStock: number;
  unitsSold: number;
  salesCount: number;
}

export interface DashboardMoney {
  revenuePaise: number;
  cogsPaise: number;
  grossProfitPaise: number;
  grossMarginPct: number | null;
  inventoryValuePaise: number;
  averageSalePaise: number;
  revenueDelta: number | null;
  profitDelta: number | null;
}

export interface DashboardRecentSale {
  id: string;
  saleCode: string;
  soldAt: string;
  customerName: string | null;
  itemsCount: number;
  status: DashboardSaleStatus;
  totalPaise: number | null;
}

export interface DashboardBestSeller {
  productId: string;
  name: string;
  sku: string;
  imageUrl: string | null;
  unitsSold: number;
  revenuePaise: number | null;
}

export interface DashboardLowStock {
  total: number;
  items: LowStockItem[];
}

export interface DashboardView {
  range: DashboardRange;
  counts: DashboardCounts;
  /** Always null for Staff, even if an Owner payload was received by mistake. */
  money: DashboardMoney | null;
  trend: DashboardTrendBucket[];
  lowStock: DashboardLowStock;
  recentSales: DashboardRecentSale[];
  bestSellers: DashboardBestSeller[];
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function trendForRole(
  trend: readonly DashboardTrendBucket[] | undefined,
  isOwner: boolean,
): DashboardTrendBucket[] {
  return (trend ?? []).map((item) => ({
    bucket: String(item.bucket),
    units_sold: numberOrZero(item.units_sold),
    sales_count: numberOrZero(item.sales_count),
    ...(isOwner
      ? {
          revenue_paise: numberOrZero(item.revenue_paise),
          profit_paise: numberOrZero(item.profit_paise),
        }
      : {}),
  }));
}

/**
 * Maps the API payload to the exact fields each role may render. Staff money is
 * discarded here, so a backend regression cannot leak cost, revenue or value
 * into a Staff screen (08-screens/02 §10).
 */
export function buildDashboardView(data: DashboardData, isOwner: boolean): DashboardView {
  const kpis = data.kpis;
  const lowStockItems = data.low_stock?.items ?? [];
  const counts: DashboardCounts = {
    products: numberOrZero(kpis.total_products),
    unitsInStock: numberOrZero(kpis.available_stock_units),
    lowStock: numberOrZero(kpis.low_stock_count),
    outOfStock: numberOrZero(kpis.out_of_stock_count),
    unitsSold: numberOrZero(kpis.units_sold),
    salesCount: numberOrZero(kpis.sales_count),
  };

  const money: DashboardMoney | null = isOwner
    ? {
        revenuePaise: numberOrZero(kpis.revenue_paise),
        cogsPaise: numberOrZero(kpis.cogs_paise),
        grossProfitPaise: numberOrZero(kpis.gross_profit_paise),
        grossMarginPct: nullableNumber(kpis.gross_margin_pct),
        inventoryValuePaise: numberOrZero(kpis.inventory_value_paise),
        averageSalePaise: numberOrZero(kpis.average_sale_paise),
        revenueDelta: nullableNumber(data.deltas?.revenue_pct),
        profitDelta: nullableNumber(data.deltas?.gross_profit_pct),
      }
    : null;

  return {
    range: data.range,
    counts,
    money,
    trend: trendForRole(data.sales_trend, isOwner),
    lowStock: {
      total: numberOrZero(data.low_stock?.total) || lowStockItems.length,
      items: lowStockItems.map((item) => ({
        ...item,
        stock_quantity: numberOrZero(item.stock_quantity),
        low_stock_threshold: numberOrZero(item.low_stock_threshold),
        stock_status:
          item.stock_status === "out" || numberOrZero(item.stock_quantity) === 0 ? "out" : "low",
      })),
    },
    recentSales: (data.recent_sales ?? []).map((sale) => ({
      id: String(sale.id),
      saleCode: String(sale.sale_code),
      soldAt: String(sale.sold_at),
      customerName: nullableString(sale.customer_name),
      itemsCount: numberOrZero(sale.items_count),
      status: sale.status === "void" ? "void" : "completed",
      totalPaise: isOwner ? numberOrZero(sale.total_paise) : null,
    })),
    bestSellers: (data.best_sellers ?? []).map((seller) => ({
      productId: String(seller.product_id),
      name: String(seller.name),
      sku: String(seller.sku),
      imageUrl: nullableString(seller.image_url),
      unitsSold: numberOrZero(seller.units_sold),
      revenuePaise: isOwner ? numberOrZero(seller.revenue_paise) : null,
    })),
  };
}
