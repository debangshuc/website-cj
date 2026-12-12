import type { ApiClient } from "@/lib/api";
import type { DashboardData, DashboardQuery } from "./types";

const DASHBOARD_PATH = "/dashboard";

/**
 * `GET /dashboard` (06-api-contract.md §7). One aggregate request fills every
 * dashboard section; the API decides the role-aware payload.
 */
export function getDashboard(api: ApiClient, query: DashboardQuery): Promise<DashboardData> {
  const params = new URLSearchParams({
    from: query.from,
    to: query.to,
    compare: "true",
  });

  return api.request<DashboardData>(`${DASHBOARD_PATH}?${params.toString()}`);
}
