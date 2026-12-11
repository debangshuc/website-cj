import type {
  InventorySummary,
  ListMeta,
  Product,
  ProductListResponse,
  ProductSaleLine,
  ProductSalesListResponse,
  StockMovement,
  StockMovementListResponse,
} from "@/features/inventory/types";

const CATEGORIES = {
  accessories: { id: "cat-accessories", name: "Accessories" },
  apparel: { id: "cat-apparel", name: "Apparel" },
  stationery: { id: "cat-stationery", name: "Stationery" },
};

export function makeProduct(overrides: Partial<Product> & Pick<Product, "name">): Product {
  const slug = overrides.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  return {
    id: `product-${slug}`,
    sku: `SKU-${slug.slice(0, 6).toUpperCase()}`,
    description: null,
    category: CATEGORIES.accessories,
    selling_price_paise: 39900,
    stock_quantity: 42,
    low_stock_threshold: 5,
    stock_status: "in",
    image_url: null,
    is_active: true,
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-11T09:30:00Z",
    purchase_price_paise: 18000,
    inventory_value_paise: 756000,
    profit_margin_pct: 54.89,
    ...overrides,
  };
}

/** Mirrors the Staff serialization: cost fields are absent, not blank. */
export function staffProduct(product: Product): Product {
  const copy = { ...product };
  delete copy.purchase_price_paise;
  delete copy.inventory_value_paise;
  delete copy.profit_margin_pct;
  return copy;
}

export const TOTE = makeProduct({ name: "Chibi Tote Bag", category: CATEGORIES.accessories });
export const HOODIE = makeProduct({
  name: "Sakura Hoodie",
  category: CATEGORIES.apparel,
  selling_price_paise: 129900,
  purchase_price_paise: 68000,
  stock_quantity: 3,
  low_stock_threshold: 5,
  stock_status: "low",
  updated_at: "2026-12-11T10:00:00Z",
});
export const PIN = makeProduct({
  name: "Enamel Pin Set",
  category: CATEGORIES.accessories,
  selling_price_paise: 24900,
  purchase_price_paise: 8000,
  stock_quantity: 0,
  low_stock_threshold: 5,
  stock_status: "out",
});
export const NOTEBOOK = makeProduct({
  name: "Grid Notebook",
  category: CATEGORIES.stationery,
  selling_price_paise: 29900,
  purchase_price_paise: 12000,
  stock_quantity: 12,
  stock_status: "in",
});
export const ARCHIVED = makeProduct({
  name: "Retired Tee",
  category: CATEGORIES.apparel,
  selling_price_paise: 89900,
  purchase_price_paise: 45000,
  stock_quantity: 0,
  stock_status: "archived",
  is_active: false,
});

export const OWNER_SUMMARY: InventorySummary = {
  total_products: 126,
  in_stock: 117,
  low_stock: 7,
  out_of_stock: 2,
  inventory_value_paise: 5_234_000,
};

export const STAFF_SUMMARY: InventorySummary = {
  total_products: 126,
  in_stock: 117,
  low_stock: 7,
  out_of_stock: 2,
};

export function makeMeta(overrides: Partial<ListMeta> = {}): ListMeta {
  return {
    page: 1,
    page_size: 25,
    total: 4,
    total_pages: 1,
    ...overrides,
  };
}

export function productListResponse(
  products: Product[],
  options: {
    summary?: InventorySummary;
    meta?: Partial<ListMeta>;
    staff?: boolean;
  } = {},
): ProductListResponse {
  return {
    data: options.staff ? products.map(staffProduct) : products,
    meta: makeMeta({
      total: products.length,
      total_pages: products.length === 0 ? 0 : 1,
      ...options.meta,
    }),
    summary: options.summary ?? (options.staff ? STAFF_SUMMARY : OWNER_SUMMARY),
  };
}

export function makeMovement(
  overrides: Partial<StockMovement> & Pick<StockMovement, "movement_type" | "quantity_delta">,
): StockMovement {
  return {
    id: `movement-${overrides.movement_type}-${Math.abs(overrides.quantity_delta)}`,
    balance_after: 42,
    unit_cost_paise: null,
    reason: null,
    note: null,
    sale_id: null,
    sale_code: null,
    created_by_name: "Owner Name",
    created_at: "2026-12-11T09:30:00Z",
    ...overrides,
  };
}

/** Mirrors the Staff serialization: the unit cost field is absent. */
export function staffMovement(movement: StockMovement): StockMovement {
  const copy = { ...movement };
  delete copy.unit_cost_paise;
  return copy;
}

export function movementListResponse(
  movements: StockMovement[],
  options: { meta?: Partial<ListMeta>; staff?: boolean } = {},
): StockMovementListResponse {
  return {
    data: options.staff ? movements.map(staffMovement) : movements,
    meta: makeMeta({
      total: movements.length,
      total_pages: movements.length === 0 ? 0 : 1,
      ...options.meta,
    }),
  };
}

export function makeSaleLine(
  overrides: Partial<ProductSaleLine> &
    Pick<ProductSaleLine, "quantity" | "unit_price_paise" | "line_total_paise">,
): ProductSaleLine {
  return {
    id: `sale-line-${overrides.quantity}-${overrides.unit_price_paise}`,
    sale_id: "sale-1",
    sale_code: "RC-000174",
    sold_at: "2026-12-11T10:00:00Z",
    status: "completed",
    unit_cost_paise: 18000,
    line_cost_paise: 18000 * overrides.quantity,
    line_profit_paise: overrides.line_total_paise - 18000 * overrides.quantity,
    ...overrides,
  };
}

/** Mirrors the Staff serialization: cost and profit fields are absent. */
export function staffSaleLine(line: ProductSaleLine): ProductSaleLine {
  const copy = { ...line };
  delete copy.unit_cost_paise;
  delete copy.line_cost_paise;
  delete copy.line_profit_paise;
  return copy;
}

export function salesListResponse(
  lines: ProductSaleLine[],
  options: { meta?: Partial<ListMeta>; staff?: boolean } = {},
): ProductSalesListResponse {
  return {
    data: options.staff ? lines.map(staffSaleLine) : lines,
    meta: makeMeta({
      total: lines.length,
      total_pages: lines.length === 0 ? 0 : 1,
      ...options.meta,
    }),
  };
}
