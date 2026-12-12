import type { DashboardData } from "@/features/dashboard/types";

const COMPARISON = { from: "2026-10-10", to: "2026-11-08" };

export const DASHBOARD_PRODUCT_PIN = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Chibi Enamel Pin",
  sku: "SKU-000012",
  image_url: null,
  stock_quantity: 2,
  low_stock_threshold: 5,
  stock_status: "low" as const,
};

export const DASHBOARD_PRODUCT_TOTE = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Chibi Tote Bag",
  sku: "SKU-000003",
  image_url: null,
  stock_quantity: 0,
  low_stock_threshold: 4,
  stock_status: "out" as const,
};

export const DASHBOARD_RECENT_SALE = {
  id: "44444444-4444-4444-8444-444444444444",
  sale_code: "RC-000174",
  sold_at: "2026-12-08T09:01:00Z",
  customer_name: "A. Sharma",
  items_count: 3,
  total_paise: 249900,
  status: "completed" as const,
};

export const DASHBOARD_WALK_IN_SALE = {
  id: "55555555-5555-4555-8555-555555555555",
  sale_code: "RC-000173",
  sold_at: "2026-12-08T06:15:00Z",
  customer_name: null,
  items_count: 1,
  total_paise: 12000,
  status: "completed" as const,
};

export function ownerDashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    range: {
      from: "2026-11-09",
      to: "2026-12-08",
      timezone: "Asia/Kolkata",
      comparison: COMPARISON,
    },
    kpis: {
      revenue_paise: 18425000,
      cogs_paise: 10842000,
      gross_profit_paise: 7583000,
      gross_margin_pct: 41.16,
      inventory_value_paise: 5234000,
      total_products: 126,
      available_stock_units: 2841,
      units_sold: 612,
      sales_count: 174,
      average_sale_paise: 105890,
      low_stock_count: 7,
      out_of_stock_count: 2,
    },
    deltas: {
      revenue_pct: 12.4,
      gross_profit_pct: 9.8,
      units_sold_pct: 4.1,
      sales_count_pct: 2,
    },
    sales_trend: [
      {
        bucket: "2026-11-16",
        revenue_paise: 6000000,
        profit_paise: 2500000,
        units_sold: 200,
        sales_count: 60,
      },
      {
        bucket: "2026-11-23",
        revenue_paise: 6425000,
        profit_paise: 2583000,
        units_sold: 212,
        sales_count: 57,
      },
      {
        bucket: "2026-11-30",
        revenue_paise: 6000000,
        profit_paise: 2500000,
        units_sold: 200,
        sales_count: 57,
      },
    ],
    low_stock: {
      total: 9,
      items: [DASHBOARD_PRODUCT_TOTE, DASHBOARD_PRODUCT_PIN],
    },
    recent_sales: [DASHBOARD_RECENT_SALE, DASHBOARD_WALK_IN_SALE],
    best_sellers: [
      {
        product_id: DASHBOARD_PRODUCT_TOTE.id,
        name: DASHBOARD_PRODUCT_TOTE.name,
        sku: DASHBOARD_PRODUCT_TOTE.sku,
        image_url: null,
        units_sold: 84,
        revenue_paise: 3351600,
        profit_paise: 1500000,
      },
      {
        product_id: DASHBOARD_PRODUCT_PIN.id,
        name: DASHBOARD_PRODUCT_PIN.name,
        sku: DASHBOARD_PRODUCT_PIN.sku,
        image_url: null,
        units_sold: 52,
        revenue_paise: 1040000,
        profit_paise: 420000,
      },
    ],
    ...overrides,
  };
}

/** Mirrors the Staff schema: counts and units only, no money keys at all. */
export function staffDashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    range: {
      from: "2026-11-09",
      to: "2026-12-08",
      timezone: "Asia/Kolkata",
      comparison: null,
    },
    kpis: {
      total_products: 126,
      available_stock_units: 2841,
      units_sold: 612,
      sales_count: 174,
      low_stock_count: 7,
      out_of_stock_count: 2,
    },
    sales_trend: [
      { bucket: "2026-11-16", units_sold: 200, sales_count: 60 },
      { bucket: "2026-11-23", units_sold: 212, sales_count: 57 },
      { bucket: "2026-11-30", units_sold: 200, sales_count: 57 },
    ],
    low_stock: {
      total: 9,
      items: [DASHBOARD_PRODUCT_TOTE, DASHBOARD_PRODUCT_PIN],
    },
    recent_sales: [
      {
        id: DASHBOARD_RECENT_SALE.id,
        sale_code: DASHBOARD_RECENT_SALE.sale_code,
        sold_at: DASHBOARD_RECENT_SALE.sold_at,
        customer_name: DASHBOARD_RECENT_SALE.customer_name,
        items_count: DASHBOARD_RECENT_SALE.items_count,
        status: "completed",
      },
      {
        id: DASHBOARD_WALK_IN_SALE.id,
        sale_code: DASHBOARD_WALK_IN_SALE.sale_code,
        sold_at: DASHBOARD_WALK_IN_SALE.sold_at,
        customer_name: null,
        items_count: 1,
        status: "completed",
      },
    ],
    best_sellers: [
      {
        product_id: DASHBOARD_PRODUCT_TOTE.id,
        name: DASHBOARD_PRODUCT_TOTE.name,
        sku: DASHBOARD_PRODUCT_TOTE.sku,
        image_url: null,
        units_sold: 84,
      },
      {
        product_id: DASHBOARD_PRODUCT_PIN.id,
        name: DASHBOARD_PRODUCT_PIN.name,
        sku: DASHBOARD_PRODUCT_PIN.sku,
        image_url: null,
        units_sold: 52,
      },
    ],
    ...overrides,
  };
}

export function emptyDashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return ownerDashboard({
    kpis: {
      revenue_paise: 0,
      cogs_paise: 0,
      gross_profit_paise: 0,
      gross_margin_pct: null,
      inventory_value_paise: 0,
      total_products: 0,
      available_stock_units: 0,
      units_sold: 0,
      sales_count: 0,
      average_sale_paise: 0,
      low_stock_count: 0,
      out_of_stock_count: 0,
    },
    deltas: {
      revenue_pct: null,
      gross_profit_pct: null,
      units_sold_pct: null,
      sales_count_pct: null,
    },
    sales_trend: [],
    low_stock: { total: 0, items: [] },
    recent_sales: [],
    best_sellers: [],
    ...overrides,
  });
}

export function noSalesDashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return emptyDashboard({
    kpis: {
      revenue_paise: 0,
      cogs_paise: 0,
      gross_profit_paise: 0,
      gross_margin_pct: null,
      inventory_value_paise: 5234000,
      total_products: 12,
      available_stock_units: 40,
      units_sold: 0,
      sales_count: 0,
      average_sale_paise: 0,
      low_stock_count: 1,
      out_of_stock_count: 0,
    },
    low_stock: {
      total: 1,
      items: [DASHBOARD_PRODUCT_PIN],
    },
    ...overrides,
  });
}
