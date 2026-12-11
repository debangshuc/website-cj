"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import {
  getSaleProductOption,
  listSalePaymentMethods,
  listSaleProductOptions,
  listSales,
} from "./api";
import type { SalesQuery } from "./types";

export const salesQueryKeys = {
  all: ["sales"] as const,
  list: (query: SalesQuery) => ["sales", "list", query] as const,
  payments: (isOwner: boolean) => ["sales", "payments", isOwner] as const,
  products: (term: string, isOwner: boolean) =>
    ["sales", "product-options", { term, isOwner }] as const,
  product: (id: string) => ["sales", "product", id] as const,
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
