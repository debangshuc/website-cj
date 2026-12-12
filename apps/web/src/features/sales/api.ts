import type { ApiClient } from "@/lib/api";
import type { ReceiptMeta } from "./receipt-data";
import type {
  CreatedSale,
  SaleCreateInput,
  SaleDetail,
  SaleEntryProduct,
  SalePaymentOption,
  SaleProductOption,
  SalesListResponse,
  SalesQuery,
} from "./types";

const SALES_PATH = "/sales";
const PRODUCTS_PATH = "/products";
const PAYMENT_METHODS_PATH = "/payment-methods";
const PRODUCT_PICKER_SIZE = 20;
const ENTRY_PICKER_SIZE = 8;

interface MetaPayload {
  payment_methods?: Array<{ id: string; name: string }>;
}

interface OwnerPaymentMethod {
  id: string;
  name: string;
  is_active: boolean;
  sort_order: number;
}

function toSalesParams(query: SalesQuery): URLSearchParams {
  const params = new URLSearchParams();

  if (query.q) {
    params.set("q", query.q);
  }

  params.set("from", query.from);
  params.set("to", query.to);

  if (query.payment !== "all") {
    params.set("payment", query.payment);
  }

  if (query.status !== "all") {
    params.set("status", query.status);
  }

  if (query.product !== "all") {
    params.set("product", query.product);
  }

  params.set("sort", query.sort);
  params.set("page", String(query.page));
  params.set("page_size", String(query.size));

  return params;
}

/** The list envelope carries `meta` and `summary` beside `data`. */
export function listSales(api: ApiClient, query: SalesQuery): Promise<SalesListResponse> {
  return api.request<SalesListResponse>(`${SALES_PATH}?${toSalesParams(query).toString()}`, {
    returnEnvelope: true,
  });
}

/**
 * Filter options include inactive methods for the Owner (they can have
 * historical sales). Staff receive active methods from `/meta`.
 */
export async function listSalePaymentMethods(
  api: ApiClient,
  isOwner: boolean,
): Promise<SalePaymentOption[]> {
  if (isOwner) {
    const methods = await api.request<OwnerPaymentMethod[]>(PAYMENT_METHODS_PATH);

    return (Array.isArray(methods) ? methods : [])
      .filter((method) => typeof method?.id === "string" && typeof method?.name === "string")
      .sort((a, b) => {
        const byOrder = (a.sort_order ?? 0) - (b.sort_order ?? 0);
        return byOrder !== 0 ? byOrder : a.name.localeCompare(b.name);
      })
      .map((method) => ({ id: method.id, name: method.name, is_active: method.is_active }));
  }

  const meta = await api.request<MetaPayload>("/meta");
  const methods = Array.isArray(meta?.payment_methods) ? meta.payment_methods : [];

  return methods
    .filter((method) => typeof method?.id === "string" && typeof method?.name === "string")
    .map((method) => ({ id: method.id, name: method.name, is_active: true }));
}

/** Searchable product filter options; Owner can also find archived products. */
export function listSaleProductOptions(
  api: ApiClient,
  term: string,
  isOwner: boolean,
): Promise<SaleProductOption[]> {
  const params = new URLSearchParams({
    page: "1",
    page_size: String(PRODUCT_PICKER_SIZE),
    sort: "name_asc",
  });

  if (term.trim()) {
    params.set("q", term.trim());
  }

  if (isOwner) {
    params.set("include_archived", "true");
  }

  return api.request<SaleProductOption[]>(`${PRODUCTS_PATH}?${params.toString()}`);
}

/** Resolves a deep-linked product UUID to its display name. */
export function getSaleProductOption(api: ApiClient, id: string): Promise<SaleProductOption> {
  return api.request<SaleProductOption>(`${PRODUCTS_PATH}/${encodeURIComponent(id)}`);
}

/**
 * Record-sale picker search (08-screens/06-sale-entry.md §3).
 * Archived products are excluded by the API for both roles; out-of-stock rows
 * still come back so the picker can show them disabled.
 */
export function searchSaleEntryProducts(api: ApiClient, term: string): Promise<SaleEntryProduct[]> {
  const params = new URLSearchParams({
    page: "1",
    page_size: String(ENTRY_PICKER_SIZE),
    sort: "name_asc",
  });

  if (term.trim()) {
    params.set("q", term.trim());
  }

  return api.request<SaleEntryProduct[]>(`${PRODUCTS_PATH}?${params.toString()}`);
}

/** A single-row probe used to distinguish "no products yet" from "no matches". */
export async function saleCatalogueExists(api: ApiClient): Promise<boolean> {
  const products = await api.request<SaleEntryProduct[]>(
    `${PRODUCTS_PATH}?page=1&page_size=1&sort=name_asc`,
  );

  return Array.isArray(products) && products.length > 0;
}

/**
 * `POST /sales` (06-api-contract.md §10). A repeat with the same
 * `client_reference` replays the existing sale with 200, so a network retry is
 * safe and never creates a second sale.
 */
export function createSale(api: ApiClient, input: SaleCreateInput): Promise<CreatedSale> {
  return api.request<CreatedSale>(SALES_PATH, { method: "POST", body: input });
}

/**
 * Receipt display fields from `GET /meta` (06-api-contract.md §6). The API
 * only returns active categories/payment methods here; the receipt uses the
 * business and footer blocks and safely defaults when a string is empty.
 */
export async function getReceiptMeta(api: ApiClient): Promise<ReceiptMeta> {
  const meta = await api.request<Partial<ReceiptMeta>>("/meta");

  return {
    business: {
      business_name: meta?.business?.business_name ?? "Retro Chibi",
      address: meta?.business?.address ?? null,
      phone: meta?.business?.phone ?? null,
      email: meta?.business?.email ?? null,
      logo_url: meta?.business?.logo_url ?? null,
    },
    receipt: { receipt_footer: meta?.receipt?.receipt_footer ?? null },
    timezone: meta?.timezone,
    currency: meta?.currency,
  };
}

/** `GET /sales/{id}` — owner and staff shapes differ by omitted cost fields. */
export function getSaleDetail(api: ApiClient, id: string): Promise<SaleDetail> {
  return api.request<SaleDetail>(`${SALES_PATH}/${encodeURIComponent(id)}`);
}

/** `POST /sales/{id}/void` (Owner only). Returns the same sale in voided state. */
export function voidSale(api: ApiClient, id: string, reason: string): Promise<SaleDetail> {
  return api.request<SaleDetail>(`${SALES_PATH}/${encodeURIComponent(id)}/void`, {
    method: "POST",
    body: { reason },
  });
}
