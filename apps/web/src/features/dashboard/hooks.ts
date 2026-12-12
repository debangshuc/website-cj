"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import { getDashboard } from "./api";
import type { DashboardQuery } from "./types";

export const dashboardQueryKeys = {
  /** Shared root so product, stock and sale writes invalidate the dashboard. */
  root: ["dashboard"] as const,
  detail: (query: DashboardQuery) => ["dashboard", query.from, query.to] as const,
};

export function useDashboard(
  api: ApiClient,
  query: DashboardQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: dashboardQueryKeys.detail(query),
    queryFn: () => getDashboard(api, query),
    enabled: options.enabled ?? true,
    staleTime: 30_000,
    /** Keep the previous range visible during a warm refetch (08-screens/02 §3). */
    placeholderData: keepPreviousData,
    /** The dashboard is a read-only overview, so returning focus should refresh it. */
    refetchOnWindowFocus: true,
  });
}
