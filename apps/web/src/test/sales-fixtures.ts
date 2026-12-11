import type {
  ListMeta,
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
};

export const PAYMENT_CARD: SalePaymentOption = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Card",
  is_active: true,
};

export const PAYMENT_BANK: SalePaymentOption = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Bank transfer",
  is_active: false,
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
