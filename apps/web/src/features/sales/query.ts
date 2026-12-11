import {
  DATE_PRESET_LABELS,
  defaultRange,
  detectDatePreset,
  isIsoDate,
  presetRange,
  rangeLabel,
  validateRange,
  type DatePreset,
} from "./dates";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  SALES_SORTS,
  SALES_STATUSES,
  type PageSize,
  type SalesQuery,
  type SalesSort,
  type SalesStatus,
} from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DATE_PRESET_OPTIONS: ReadonlyArray<{ value: DatePreset; label: string }> = (
  ["today", "last7", "last30", "this_month", "last_month", "custom"] as const
).map((value) => ({ value, label: DATE_PRESET_LABELS[value] }));

export const STATUS_OPTIONS: ReadonlyArray<{ value: SalesStatus; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "void", label: "Voided" },
];

export const SORT_OPTIONS: ReadonlyArray<{ value: SalesSort; label: string }> = [
  { value: "sold_at_desc", label: "Newest first" },
  { value: "sold_at_asc", label: "Oldest first" },
  { value: "total_desc", label: "Highest total" },
  { value: "profit_desc", label: "Highest profit" },
];

export function sortOptionsForRole(isOwner: boolean) {
  return SORT_OPTIONS.filter((option) => option.value !== "profit_desc" || isOwner);
}

export function statusLabel(value: SalesStatus): string {
  return STATUS_OPTIONS.find((option) => option.value === value)?.label ?? "All statuses";
}

export function sortLabel(value: SalesSort): string {
  return SORT_OPTIONS.find((option) => option.value === value)?.label ?? "Newest first";
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

function isSalesStatus(value: string): value is SalesStatus {
  return (SALES_STATUSES as readonly string[]).includes(value);
}

function isSalesSort(value: string): value is SalesSort {
  return (SALES_SORTS as readonly string[]).includes(value);
}

function isPageSize(value: number): value is PageSize {
  return (PAGE_SIZES as readonly number[]).includes(value);
}

type SearchParamsLike = { get(name: string): string | null };

export interface ParsedSalesQuery {
  query: SalesQuery;
  /** Shown as a small inline notice when an old or malformed URL is opened. */
  notices: string[];
}

/** The default list state: last 30 IST days, newest first, 25 rows. */
export function defaultSalesQuery(today: string): SalesQuery {
  const range = defaultRange(today);

  return {
    q: "",
    from: range.from,
    to: range.to,
    payment: "all",
    status: "all",
    product: "all",
    sort: "sold_at_desc",
    page: 1,
    size: DEFAULT_PAGE_SIZE,
  };
}

/**
 * Reads list state from the URL. Invalid values fall back to their defaults
 * with a notice; UUID filters fall back to "all" (08-screens/05-sales.md §10).
 */
export function parseSalesQuery(params: SearchParamsLike, today: string): ParsedSalesQuery {
  const notices: string[] = [];
  const defaults = defaultSalesQuery(today);

  const q = (params.get("q") ?? "").trim().slice(0, 100);

  const rawFrom = (params.get("from") ?? "").trim();
  const rawTo = (params.get("to") ?? "").trim();
  let from = defaults.from;
  let to = defaults.to;

  if (rawFrom || rawTo) {
    const invalid = validateRange(rawFrom, rawTo, today);

    if (invalid) {
      notices.push("That date range isn't available. Showing the last 30 days.");
    } else {
      from = rawFrom;
      to = rawTo;
    }
  }

  const rawPayment = (params.get("payment") ?? "all").trim();
  let payment = "all";

  if (rawPayment !== "" && rawPayment !== "all") {
    if (isUuid(rawPayment)) {
      payment = rawPayment;
    } else {
      notices.push("That payment filter isn't available. Showing all payments.");
    }
  }

  const rawProduct = (params.get("product") ?? "all").trim();
  let product = "all";

  if (rawProduct !== "" && rawProduct !== "all") {
    if (isUuid(rawProduct)) {
      product = rawProduct;
    } else {
      notices.push("That product filter isn't available. Showing all products.");
    }
  }

  const rawStatus = (params.get("status") ?? "all").trim().toLowerCase();
  let status: SalesStatus = "all";

  if (isSalesStatus(rawStatus)) {
    status = rawStatus;
  } else if (rawStatus !== "all") {
    notices.push("That status filter isn't available. Showing all sales.");
  }

  const rawSort = (params.get("sort") ?? "sold_at_desc").trim();
  let sort: SalesSort = "sold_at_desc";

  if (isSalesSort(rawSort)) {
    sort = rawSort;
  } else if (rawSort !== "sold_at_desc") {
    notices.push("That sort order isn't available. Showing newest first.");
  }

  const rawPage = params.get("page");
  let page = 1;

  if (rawPage !== null) {
    const parsed = Number(rawPage);

    if (Number.isInteger(parsed) && parsed >= 1) {
      page = parsed;
    } else {
      notices.push("That page isn't available. Showing page 1.");
    }
  }

  const rawSize = params.get("size");
  let size: PageSize = DEFAULT_PAGE_SIZE;

  if (rawSize !== null) {
    const parsed = Number(rawSize);

    if (isPageSize(parsed)) {
      size = parsed;
    } else {
      notices.push("That page size isn't available. Showing 25 per page.");
    }
  }

  return {
    query: { q, from, to, payment, status, product, sort, page, size },
    notices,
  };
}

/** Staff never keeps the Owner-only profit sort, even from a hand-edited URL. */
export function sanitiseSalesQueryForRole(query: SalesQuery, isOwner: boolean): SalesQuery {
  if (isOwner || query.sort !== "profit_desc") {
    return query;
  }

  return { ...query, sort: "sold_at_desc", page: 1 };
}

/**
 * Canonical, shareable URL. The default last-30-days range is omitted so
 * `/sales` stays clean; parameter order is stable for tests and history.
 */
export function buildSalesHref(query: SalesQuery, today: string): string {
  const params = new URLSearchParams();
  const defaults = defaultSalesQuery(today);

  if (query.q) {
    params.set("q", query.q);
  }

  if (query.from !== defaults.from || query.to !== defaults.to) {
    params.set("from", query.from);
    params.set("to", query.to);
  }

  if (query.payment !== "all") {
    params.set("payment", query.payment);
  }

  if (query.status !== "all") {
    params.set("status", query.status);
  }

  if (query.product !== "all") {
    params.set("product", query.product);
  }

  if (query.sort !== "sold_at_desc") {
    params.set("sort", query.sort);
  }

  if (query.page > 1) {
    params.set("page", String(query.page));
  }

  if (query.size !== DEFAULT_PAGE_SIZE) {
    params.set("size", String(query.size));
  }

  const search = params.toString();
  return search ? `/sales?${search}` : "/sales";
}

/** Any change from the default state, including sort and dates. */
export function hasActiveFilters(query: SalesQuery, today: string): boolean {
  const defaults = defaultSalesQuery(today);

  return (
    query.q.length > 0 ||
    query.from !== defaults.from ||
    query.to !== defaults.to ||
    query.payment !== "all" ||
    query.status !== "all" ||
    query.product !== "all" ||
    query.sort !== defaults.sort
  );
}

/** Filters that can make a non-empty range return no rows. */
export function hasResultFilters(query: SalesQuery, today: string): boolean {
  const defaults = defaultSalesQuery(today);

  return (
    query.q.length > 0 ||
    query.payment !== "all" ||
    query.status !== "all" ||
    query.product !== "all" ||
    query.from !== defaults.from ||
    query.to !== defaults.to
  );
}

export function activeFilterCount(query: SalesQuery, today: string): number {
  const defaults = defaultSalesQuery(today);
  let count = 0;

  if (query.q) count += 1;
  if (query.from !== defaults.from || query.to !== defaults.to) count += 1;
  if (query.payment !== "all") count += 1;
  if (query.status !== "all") count += 1;
  if (query.product !== "all") count += 1;
  if (query.sort !== defaults.sort) count += 1;

  return count;
}

/** Clamps values coming from local controls before they reach state or the URL. */
export function normaliseSalesQuery(query: SalesQuery, today: string): SalesQuery {
  const defaults = defaultSalesQuery(today);
  const validRange = !validateRange(query.from, query.to, today);

  return {
    ...query,
    q: query.q.trim().slice(0, 100),
    from: validRange ? query.from : defaults.from,
    to: validRange ? query.to : defaults.to,
    payment: query.payment === "all" || isUuid(query.payment) ? query.payment : "all",
    status: isSalesStatus(query.status) ? query.status : "all",
    product: query.product === "all" || isUuid(query.product) ? query.product : "all",
    sort: isSalesSort(query.sort) ? query.sort : "sold_at_desc",
    page: Number.isInteger(query.page) && query.page >= 1 ? query.page : 1,
    size: isPageSize(query.size) ? query.size : DEFAULT_PAGE_SIZE,
  };
}

/** Date preset shown in the toolbar for the current range. */
export function datePresetFor(query: SalesQuery, today: string): DatePreset {
  return detectDatePreset(query.from, query.to, today);
}

export function presetDateRange(preset: Exclude<DatePreset, "custom">, today: string) {
  return presetRange(preset, today);
}

export function rangeSummaryLabel(query: SalesQuery, today: string): string {
  return rangeLabel(query.from, query.to, today);
}

export function isFutureDate(value: string, today: string): boolean {
  return isIsoDate(value) && value > today;
}
