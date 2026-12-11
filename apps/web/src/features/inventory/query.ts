import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  PRODUCT_SORTS,
  STOCK_FILTERS,
  type InventoryQuery,
  type PageSize,
  type ProductSort,
  type StockFilter,
} from "./types";

export const DEFAULT_INVENTORY_QUERY: InventoryQuery = {
  q: "",
  category: "all",
  stock: "all",
  sort: "name_asc",
  page: 1,
  size: DEFAULT_PAGE_SIZE,
  includeArchived: false,
};

export const STOCK_FILTER_OPTIONS: ReadonlyArray<{ value: StockFilter; label: string }> = [
  { value: "all", label: "All stock" },
  { value: "in", label: "In stock" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Out of stock" },
  { value: "archived", label: "Archived" },
];

export const SORT_OPTIONS: ReadonlyArray<{ value: ProductSort; label: string }> = [
  { value: "name_asc", label: "Name A–Z" },
  { value: "name_desc", label: "Name Z–A" },
  { value: "stock_asc", label: "Stock: low to high" },
  { value: "stock_desc", label: "Stock: high to low" },
  { value: "price_asc", label: "Selling price: low to high" },
  { value: "price_desc", label: "Selling price: high to low" },
  { value: "updated_desc", label: "Recently updated" },
];

export function stockFilterLabel(value: StockFilter): string {
  return STOCK_FILTER_OPTIONS.find((option) => option.value === value)?.label ?? "All stock";
}

export function sortLabel(value: ProductSort): string {
  return SORT_OPTIONS.find((option) => option.value === value)?.label ?? "Name A–Z";
}

function isStockFilter(value: string): value is StockFilter {
  return (STOCK_FILTERS as readonly string[]).includes(value);
}

function isProductSort(value: string): value is ProductSort {
  return (PRODUCT_SORTS as readonly string[]).includes(value);
}

function isPageSize(value: number): value is PageSize {
  return (PAGE_SIZES as readonly number[]).includes(value);
}

type SearchParamsLike = { get(name: string): string | null };

export interface ParsedInventoryQuery {
  query: InventoryQuery;
  /** Shown as a small inline notice when an old or malformed URL is opened. */
  notices: string[];
}

/**
 * Reads the list state from the URL. Every invalid value falls back to its
 * default and adds a notice (08-screens/03-inventory.md §10).
 */
export function parseInventoryQuery(params: SearchParamsLike): ParsedInventoryQuery {
  const notices: string[] = [];

  const rawQ = params.get("q") ?? "";
  const q = rawQ.trim().slice(0, 100);

  const rawCategory = params.get("category") ?? "all";
  const category = rawCategory.trim() === "" ? "all" : rawCategory.trim();

  const rawStock = (params.get("stock") ?? "all").trim().toLowerCase();
  let stock: StockFilter = "all";

  if (isStockFilter(rawStock)) {
    stock = rawStock;
  } else if (rawStock !== "all") {
    notices.push("That stock filter isn't available. Showing all stock.");
  }

  const rawSort = (params.get("sort") ?? "name_asc").trim();
  let sort: ProductSort = "name_asc";

  if (isProductSort(rawSort)) {
    sort = rawSort;
  } else if (rawSort !== "name_asc") {
    notices.push("That sort order isn't available. Showing name A–Z.");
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

  const includeArchived = ["1", "true"].includes(
    (params.get("include_archived") ?? "").toLowerCase(),
  );

  return {
    query: { q, category, stock, sort, page, size, includeArchived },
    notices,
  };
}

/** Staff never gets the archived view even from a hand-edited URL. */
export function sanitiseQueryForRole(query: InventoryQuery, isOwner: boolean): InventoryQuery {
  if (isOwner) {
    return query;
  }

  if (query.stock === "archived" || query.includeArchived) {
    return { ...query, stock: "all", includeArchived: false, page: 1 };
  }

  return query;
}

/**
 * Canonical, shareable URL. Defaults are omitted so `/inventory` stays clean;
 * parameter order is stable for tests and back/forward navigation.
 */
export function buildInventoryHref(query: InventoryQuery): string {
  const params = new URLSearchParams();

  if (query.q) {
    params.set("q", query.q);
  }

  if (query.category !== "all") {
    params.set("category", query.category);
  }

  if (query.stock !== "all") {
    params.set("stock", query.stock);
  }

  if (query.sort !== "name_asc") {
    params.set("sort", query.sort);
  }

  if (query.page > 1) {
    params.set("page", String(query.page));
  }

  if (query.size !== DEFAULT_PAGE_SIZE) {
    params.set("size", String(query.size));
  }

  if (query.includeArchived) {
    params.set("include_archived", "1");
  }

  const search = params.toString();
  return search ? `/inventory?${search}` : "/inventory";
}

/** Filters that change the result set, excluding sort. */
export function hasActiveFilters(query: InventoryQuery): boolean {
  return (
    query.q.length > 0 || query.category !== "all" || query.stock !== "all" || query.includeArchived
  );
}

export function isArchivedView(query: InventoryQuery): boolean {
  return query.stock === "archived";
}

/** Clamps values coming from local controls before they reach state or the URL. */
export function normaliseInventoryQuery(query: InventoryQuery): InventoryQuery {
  return {
    ...query,
    q: query.q.trim().slice(0, 100),
    category: query.category.trim() || "all",
    page: Number.isInteger(query.page) && query.page >= 1 ? query.page : 1,
    size: isPageSize(query.size) ? query.size : DEFAULT_PAGE_SIZE,
  };
}
