import type { ApiClient } from "@/lib/api";
import type { SalePaymentOption, SaleProductOption, SalesListResponse, SalesQuery } from "./types";

const SALES_PATH = "/sales";
const PRODUCTS_PATH = "/products";
const PAYMENT_METHODS_PATH = "/payment-methods";
const PRODUCT_PICKER_SIZE = 20;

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
