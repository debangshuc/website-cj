import { defaultRange, detectDatePreset, validateRange, type DatePreset } from "./dates";
import type { DashboardQuery } from "./types";

type SearchParamsLike = { get(name: string): string | null };

export interface ParsedDashboardQuery {
  query: DashboardQuery;
  /** The matching named preset, or `null` for a custom range. */
  preset: DatePreset | null;
  /** Shown inline when a malformed or stale URL falls back to the default. */
  notice: string | null;
}

export function defaultDashboardQuery(today: string): DashboardQuery {
  const range = defaultRange(today);
  return { from: range.from, to: range.to };
}

/** Reads `?from`/`?to`; invalid values fall back to the last 30 days. */
export function parseDashboardQuery(params: SearchParamsLike, today: string): ParsedDashboardQuery {
  const defaults = defaultDashboardQuery(today);
  const rawFrom = (params.get("from") ?? "").trim();
  const rawTo = (params.get("to") ?? "").trim();

  if (!rawFrom && !rawTo) {
    return { query: defaults, preset: "last30", notice: null };
  }

  const invalid = validateRange(rawFrom, rawTo, today);

  if (invalid) {
    return {
      query: defaults,
      preset: "last30",
      notice: "That date range isn't available. Showing the last 30 days.",
    };
  }

  return {
    query: { from: rawFrom, to: rawTo },
    preset: detectDatePreset(rawFrom, rawTo, today),
    notice: null,
  };
}

/** The dashboard URL always carries both inclusive IST dates. */
export function buildDashboardHref(query: DashboardQuery): string {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  return `/?${params.toString()}`;
}
