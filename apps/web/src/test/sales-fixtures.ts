import type {
  CreatedSale,
  ListMeta,
  SaleDetail,
  SaleDetailItem,
  SaleEntryProduct,
  SaleListItem,
  SalePaymentOption,
  SaleProductOption,
  SalesListResponse,
  SalesSummary,
} from "@/features/sales/types";

export const PAYMENT_UPI: SalePaymentOption = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "UPI",
  is_active: true,
  sort_order: 0,
};

export const PAYMENT_CARD: SalePaymentOption = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Card",
  is_active: true,
  sort_order: 1,
};

export const PAYMENT_BANK: SalePaymentOption = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Bank transfer",
  is_active: false,
  sort_order: 2,
};

export const PRODUCT_TOTE: SaleProductOption = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Chibi Tote Bag",
  sku: "SKU-TOTE",
};

export const PRODUCT_HOODIE: SaleProductOption = {
  id: "55555555-5555-4555-8555-555555555555",
  name: "Sakura Hoodie",
  sku: "SKU-HOODIE",
};

export function makeSale(
  overrides: Partial<SaleListItem> & Pick<SaleListItem, "id">,
): SaleListItem {
  const suffix = overrides.id.slice(-3).toUpperCase();

  return {
    sale_code: `RC-000${suffix}`,
    sold_at: "2026-12-08T09:01:00Z",
    customer_name: "A. Sharma",
    customer_phone: "98765 43210",
    items_count: 3,
    units_count: 4,
    payment_method_name: "UPI",
    total_paise: 249_900,
    gross_profit_paise: 112_000,
    status: "completed",
    created_by_name: "Owner Name",
    ...overrides,
  };
}

/** Mirrors the Staff serialization: profit is absent, not null. */
export function staffSale(sale: SaleListItem): SaleListItem {
  const copy = { ...sale };
  delete copy.gross_profit_paise;
  return copy;
}

export const OWNER_SUMMARY: SalesSummary = {
  sales_count: 174,
  units_count: 612,
  revenue_paise: 18_425_000,
  gross_profit_paise: 7_583_000,
};

export const STAFF_SUMMARY: SalesSummary = {
  sales_count: 174,
  units_count: 612,
};

export function makeSalesMeta(overrides: Partial<ListMeta> = {}): ListMeta {
  return {
    page: 1,
    page_size: 25,
    total: 174,
    total_pages: 7,
    ...overrides,
  };
}

export function salesListResponse(
  sales: SaleListItem[],
  options: {
    summary?: SalesSummary;
    meta?: Partial<ListMeta>;
    staff?: boolean;
  } = {},
): SalesListResponse {
  return {
    data: options.staff ? sales.map(staffSale) : sales,
    meta: makeSalesMeta({
      total: sales.length,
      total_pages: sales.length === 0 ? 0 : 1,
      ...options.meta,
    }),
    summary: options.summary ?? (options.staff ? STAFF_SUMMARY : OWNER_SUMMARY),
  };
}

export const SALE_A = makeSale({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  sale_code: "RC-000174",
  sold_at: "2026-12-08T09:01:00Z",
});

export const SALE_B = makeSale({
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  sale_code: "RC-000173",
  sold_at: "2026-12-07T04:15:00Z",
  customer_name: null,
  customer_phone: null,
  items_count: 1,
  units_count: 1,
  payment_method_name: "Card",
  total_paise: 129_900,
  gross_profit_paise: 61_900,
});

export const SALE_VOID = makeSale({
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  sale_code: "RC-000172",
  sold_at: "2026-12-06T11:45:00Z",
  customer_name: "M. Iyer",
  status: "void",
  total_paise: 399_000,
  gross_profit_paise: -12_000,
});

/* -------------------------------------------------------------------------- */
/* Sale-detail fixtures (08-screens/07)                                       */
/* -------------------------------------------------------------------------- */

export function makeSaleDetailItem(
  overrides: Partial<SaleDetailItem> & Pick<SaleDetailItem, "id">,
): SaleDetailItem {
  const quantity = overrides.quantity ?? 1;
  const unitPrice = overrides.unit_price_paise ?? 39_900;
  const unitCost = overrides.unit_cost_paise ?? 22_000;

  return {
    product_id: "44444444-4444-4444-8444-444444444444",
    product_name: "Chibi Tote Bag",
    sku: "SKU-000003",
    quantity,
    unit_price_paise: unitPrice,
    line_total_paise: unitPrice * quantity,
    unit_cost_paise: unitCost,
    line_cost_paise: unitCost * quantity,
    line_profit_paise: (unitPrice - unitCost) * quantity,
    ...overrides,
  };
}

export const SALE_DETAIL_ITEMS: SaleDetailItem[] = [
  makeSaleDetailItem({
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    product_name: "Chibi Tote Bag",
    sku: "SKU-000003",
    quantity: 2,
    unit_price_paise: 39_900,
    unit_cost_paise: 22_000,
  }),
  makeSaleDetailItem({
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    product_id: "66666666-6666-4666-8666-666666666666",
    product_name: "Chibi Enamel Pin",
    sku: "SKU-000012",
    unit_price_paise: 12_900,
    unit_cost_paise: 4_000,
  }),
];

export function makeSaleDetail(overrides: Partial<SaleDetail> = {}): SaleDetail {
  const items = overrides.items ?? SALE_DETAIL_ITEMS;
  const subtotal = items.reduce((sum, item) => sum + item.line_total_paise, 0);
  const totalCost = items.reduce((sum, item) => sum + (item.line_cost_paise ?? 0), 0);

  return {
    id: SALE_A.id,
    sale_code: SALE_A.sale_code,
    client_reference: "0f0b1d3e-7c2a-4f9e-9f8a-2a1b3c4d5e6f",
    sold_at: "2026-12-08T09:01:00Z",
    status: "completed",
    payment_method_id: PAYMENT_UPI.id,
    payment_method_name: PAYMENT_UPI.name,
    customer_name: "A. Sharma",
    customer_phone: "98765 43210",
    note: "Gift wrap",
    subtotal_paise: subtotal,
    total_paise: subtotal,
    created_by: "11111111-1111-4111-8111-111111111111",
    created_by_name: "Staff Name",
    created_at: "2026-12-08T09:01:00Z",
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
    items,
    total_cost_paise: totalCost,
    gross_profit_paise: subtotal - totalCost,
    gross_margin_pct:
      subtotal > 0 ? Math.round(((subtotal - totalCost) / subtotal) * 10_000) / 100 : null,
    ...overrides,
  };
}

export const SALE_DETAIL: SaleDetail = makeSaleDetail();

/** Mirrors the Staff serialization: financial keys are absent, not null. */
export function staffSaleDetail(sale: SaleDetail = SALE_DETAIL): SaleDetail {
  const items = sale.items.map((item) => {
    const copy = { ...item };
    delete copy.unit_cost_paise;
    delete copy.line_cost_paise;
    delete copy.line_profit_paise;
    return copy;
  });
  const copy = { ...sale, items };
  delete copy.total_cost_paise;
  delete copy.gross_profit_paise;
  delete copy.gross_margin_pct;
  return copy;
}

export const SALE_DETAIL_VOID: SaleDetail = makeSaleDetail({
  status: "void",
  voided_at: "2026-12-08T09:15:00Z",
  voided_by: "11111111-1111-4111-8111-111111111111",
  voided_by_name: "Owner Name",
  void_reason: "Wrong quantity entered",
});

/* -------------------------------------------------------------------------- */
/* Record-sale fixtures                                                       */
/* -------------------------------------------------------------------------- */

export const ENTRY_TOTE: SaleEntryProduct = {
  id: PRODUCT_TOTE.id,
  name: PRODUCT_TOTE.name,
  sku: PRODUCT_TOTE.sku,
  selling_price_paise: 39_900,
  purchase_price_paise: 18_000,
  stock_quantity: 42,
  low_stock_threshold: 5,
  stock_status: "in",
  image_url: null,
  is_active: true,
};

export const ENTRY_PIN: SaleEntryProduct = {
  id: "66666666-6666-4666-8666-666666666666",
  name: "Chibi Enamel Pin",
  sku: "SKU-PIN",
  selling_price_paise: 12_900,
  purchase_price_paise: 4_000,
  stock_quantity: 3,
  low_stock_threshold: 5,
  stock_status: "low",
  image_url: null,
  is_active: true,
};

export const ENTRY_HOODIE: SaleEntryProduct = {
  id: PRODUCT_HOODIE.id,
  name: PRODUCT_HOODIE.name,
  sku: PRODUCT_HOODIE.sku,
  selling_price_paise: 129_900,
  purchase_price_paise: 60_000,
  stock_quantity: 12,
  low_stock_threshold: 4,
  stock_status: "in",
  image_url: null,
  is_active: true,
};

export const ENTRY_OUT_OF_STOCK: SaleEntryProduct = {
  id: "77777777-7777-4777-8777-777777777777",
  name: "Sold Out Sticker",
  sku: "SKU-STICKER",
  selling_price_paise: 5_000,
  purchase_price_paise: 1_000,
  stock_quantity: 0,
  low_stock_threshold: 2,
  stock_status: "out",
  image_url: null,
  is_active: true,
};

/** Mirrors the list envelope the product picker consumes. */
export function entryProductsResponse(products: SaleEntryProduct[]) {
  return {
    data: products,
    meta: {
      page: 1,
      page_size: 8,
      total: products.length,
      total_pages: products.length === 0 ? 0 : 1,
    },
    summary: {
      total_products: products.length,
      in_stock: products.filter((product) => product.stock_quantity > 0).length,
      low_stock: products.filter(
        (product) =>
          product.stock_quantity > 0 && product.stock_quantity <= product.low_stock_threshold,
      ).length,
      out_of_stock: products.filter((product) => product.stock_quantity === 0).length,
      inventory_value_paise: 0,
    },
  };
}

export function makeCreatedSale(overrides: Partial<CreatedSale> = {}): CreatedSale {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    sale_code: "RC-000175",
    total_paise: 92_700,
    status: "completed",
    ...overrides,
  };
}
