"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import {
  createSale,
  getReceiptMeta,
  getSaleDetail,
  getSaleProductOption,
  listSalePaymentMethods,
  listSaleProductOptions,
  listSales,
  saleCatalogueExists,
  searchSaleEntryProducts,
  voidSale,
} from "./api";
import { withSaleMargin } from "./sale-detail";
import type { SaleCreateInput, SaleDetail, SalesQuery } from "./types";

export const salesQueryKeys = {
  all: ["sales"] as const,
  list: (query: SalesQuery) => ["sales", "list", query] as const,
  detail: (id: string) => ["sales", "detail", id] as const,
  payments: (isOwner: boolean) => ["sales", "payments", isOwner] as const,
  products: (term: string, isOwner: boolean) =>
    ["sales", "product-options", { term, isOwner }] as const,
  product: (id: string) => ["sales", "product", id] as const,
  receiptMeta: ["meta", "receipt"] as const,
};

/** Shared root so a stock conflict can refresh every picker result. */
export const saleEntryQueryKeys = {
  products: ["sales", "entry-products"] as const,
  productSearch: (term: string) => ["sales", "entry-products", term] as const,
  catalogue: ["sales", "entry-catalogue"] as const,
};

export function useSalesList(
  api: ApiClient,
  query: SalesQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: salesQueryKeys.list(query),
    queryFn: () => listSales(api, query),
    enabled: options.enabled ?? true,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

/** Sale detail stays cached briefly so going back to the list is instant. */
export function useSaleDetail(api: ApiClient, id: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: salesQueryKeys.detail(id),
    queryFn: () => getSaleDetail(api, id),
    enabled: (options.enabled ?? true) && id.length > 0,
    staleTime: 15_000,
  });
}

/**
 * Receipt header/footer comes from `/meta`, which is safe for both roles and
 * cached briefly. A failure is surfaced only when the user asks for a PDF.
 */
export function useReceiptMeta(api: ApiClient, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: salesQueryKeys.receiptMeta,
    queryFn: () => getReceiptMeta(api),
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** A payment-option failure is non-fatal: the filter falls back to "All". */
export function useSalePaymentMethods(
  api: ApiClient,
  isOwner: boolean,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: salesQueryKeys.payments(isOwner),
    queryFn: () => listSalePaymentMethods(api, isOwner),
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useSaleProductOptions(
  api: ApiClient,
  term: string,
  isOwner: boolean,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: salesQueryKeys.products(term, isOwner),
    queryFn: () => listSaleProductOptions(api, term, isOwner),
    enabled: options.enabled ?? true,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useSaleProductOption(
  api: ApiClient,
  id: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: salesQueryKeys.product(id),
    queryFn: () => getSaleProductOption(api, id),
    enabled: (options.enabled ?? true) && id !== "all",
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Debounced picker search; the term is only non-empty after 300 ms. */
export function useSaleEntryProducts(
  api: ApiClient,
  term: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: saleEntryQueryKeys.productSearch(term),
    queryFn: () => searchSaleEntryProducts(api, term),
    enabled: (options.enabled ?? true) && term.trim().length > 0,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** Distinguishes an empty catalogue from an empty search result. */
export function useSaleEntryCatalogue(api: ApiClient, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: saleEntryQueryKeys.catalogue,
    queryFn: () => saleCatalogueExists(api),
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** A recorded sale affects the sales ledger, product stock and dashboard. */
export function useCreateSale(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: SaleCreateInput) => createSale(api, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: salesQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]).then(() => undefined),
  });
}

/**
 * Voiding restores product stock and changes every aggregate that reads the
 * sale ledger, so refresh sales, products/movements, dashboard and reports.
 * The void response is written into the detail cache first for an immediate
 * voided banner; the invalidation then reconciles with the server.
 */
export function useVoidSale(api: ApiClient, saleId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (reason: string) => voidSale(api, saleId, reason),
    onSuccess: (sale) => {
      queryClient.setQueryData<SaleDetail>(salesQueryKeys.detail(saleId), (current) =>
        withSaleMargin(current ? { ...current, ...sale } : sale),
      );

      return Promise.all([
        queryClient.invalidateQueries({ queryKey: salesQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
      ]).then(() => undefined);
    },
  });
}
