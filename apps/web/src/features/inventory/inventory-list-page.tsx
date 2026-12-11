"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { useAuth } from "@/features/auth/use-auth";
import type { InventoryCategoryOption } from "./api";
import {
  buildInventoryHref,
  hasActiveFilters,
  normaliseInventoryQuery,
  parseInventoryQuery,
  sanitiseQueryForRole,
  sortLabel,
} from "./query";
import { useInventoryCategories, useProductList } from "./hooks";
import type { InventoryQuery } from "./types";
import { InventoryTable, type SortColumn } from "./components/inventory-table";
import { InventoryToolbar } from "./components/inventory-toolbar";
import { SummaryStrip } from "./components/summary-strip";
import {
  InventoryEmptyState,
  InventoryErrorState,
  InventoryLoadingState,
  type InventoryEmptyKind,
} from "./components/inventory-states";

function emptyKindFor(query: InventoryQuery): InventoryEmptyKind {
  if (query.q) {
    return "search";
  }

  if (query.stock === "low") {
    return "low";
  }

  if (query.stock === "out") {
    return "out";
  }

  if (query.stock === "archived") {
    return "archived";
  }

  if (query.category !== "all") {
    return "category";
  }

  return "none";
}

function nextSortFor(column: SortColumn, current: InventoryQuery["sort"]): InventoryQuery["sort"] {
  switch (column) {
    case "name":
      return current === "name_asc" ? "name_desc" : "name_asc";
    case "stock":
      return current === "stock_asc" ? "stock_desc" : "stock_asc";
    case "price":
      return current === "price_asc" ? "price_desc" : "price_asc";
    default:
      return "updated_desc";
  }
}

function hrefKey(href: string): string {
  const index = href.indexOf("?");
  return index >= 0 ? href.slice(index + 1) : "";
}

/**
 * `/inventory` list (08-screens/03-inventory.md). Search, filters, sort and
 * pagination live in the URL; role-aware columns and the archived view come
 * from the signed-in profile, never from a client-side preference.
 */
export function InventoryListPage() {
  const { api, user } = useAuth();
  const router = useRouter();
  const rawSearchParams = useSearchParams();
  const searchParamsKey = rawSearchParams.toString();

  const isOwner = user?.role === "owner";
  const role = user?.role ?? "staff";

  const [initial] = useState(() => parseInventoryQuery(rawSearchParams));
  const [query, setQuery] = useState<InventoryQuery>(initial.query);
  const [searchText, setSearchText] = useState(initial.query.q);
  const [notice, setNotice] = useState<string | null>(initial.notices[0] ?? null);
  const [announcement, setAnnouncement] = useState("");
  const queryRef = useRef<InventoryQuery>(initial.query);
  const lastUrlRef = useRef(searchParamsKey);
  const sizeChangeRef = useRef(false);

  const effectiveQuery = useMemo(() => sanitiseQueryForRole(query, isOwner), [query, isOwner]);

  const productsQuery = useProductList(api, effectiveQuery, { enabled: Boolean(user) });
  const categoriesQuery = useInventoryCategories(api, isOwner, { enabled: Boolean(user) });

  const data = productsQuery.data;
  const summary = data?.summary;
  const meta = data?.meta;
  const products = useMemo(() => data?.data ?? [], [data]);
  const isInitialLoading = productsQuery.isPending && !data;

  // Browser back/forward and deep links can replace the URL while the list is
  // mounted; mirror that into local state once per URL change.
  useEffect(() => {
    if (searchParamsKey === lastUrlRef.current) {
      return;
    }

    lastUrlRef.current = searchParamsKey;
    const parsed = parseInventoryQuery(new URLSearchParams(searchParamsKey));
    const next = sanitiseQueryForRole(parsed.query, isOwner);
    queryRef.current = next;
    setQuery(next);
    setSearchText(next.q);
    setNotice(parsed.notices[0] ?? null);
  }, [searchParamsKey, isOwner]);

  // A Staff profile must never keep an archived view it cannot request.
  useEffect(() => {
    if (!user || isOwner) {
      return;
    }

    const current = queryRef.current;

    if (current.stock !== "archived" && !current.includeArchived) {
      return;
    }

    const next: InventoryQuery = {
      ...current,
      stock: "all",
      includeArchived: false,
      page: 1,
    };
    const href = buildInventoryHref(next);
    queryRef.current = next;
    lastUrlRef.current = hrefKey(href);
    setQuery(next);
    setNotice("The archived view is only available to the Owner.");
    router.replace(href, { scroll: false });
  }, [isOwner, router, user]);

  function applyQuery(patch: Partial<InventoryQuery>, options: { resetPage?: boolean } = {}) {
    const merged = { ...queryRef.current, ...patch };

    if (options.resetPage) {
      merged.page = 1;
    }

    const next = sanitiseQueryForRole(normaliseInventoryQuery(merged), isOwner);
    const currentHref = buildInventoryHref(queryRef.current);
    const nextHref = buildInventoryHref(next);

    if (nextHref === currentHref) {
      return;
    }

    queryRef.current = next;
    lastUrlRef.current = hrefKey(nextHref);
    setQuery(next);
    setNotice(null);

    if (patch.q !== undefined) {
      setSearchText(next.q);
    }

    router.replace(nextHref, { scroll: false });
  }

  function handleSearch(value: string) {
    const next = value.trim();

    if (next === queryRef.current.q) {
      return;
    }

    applyQuery({ q: next }, { resetPage: true });
    setAnnouncement(next ? `Showing results for ${next}` : "Search cleared");
  }

  function handleApply(patch: Partial<InventoryQuery>) {
    applyQuery(patch, { resetPage: true });

    if (patch.sort) {
      setAnnouncement(`Sorted by ${sortLabel(patch.sort)}`);
    }
  }

  function handleSort(column: SortColumn) {
    const sort = nextSortFor(column, queryRef.current.sort);
    applyQuery({ sort }, { resetPage: true });
    setAnnouncement(`Sorted by ${sortLabel(sort)}`);
  }

  function handlePage(page: number) {
    if (sizeChangeRef.current) {
      sizeChangeRef.current = false;
      return;
    }

    applyQuery({ page });
    setAnnouncement(`Page ${page}`);
  }

  function handlePageSize(size: number) {
    sizeChangeRef.current = true;
    applyQuery({ size: size as InventoryQuery["size"], page: 1 });
    setAnnouncement(`Showing ${size} products per page`);
  }

  const categoryOptions = useMemo(() => {
    const byId = new Map<string, InventoryCategoryOption>();
    const archivedView = effectiveQuery.stock === "archived" || effectiveQuery.includeArchived;

    for (const category of categoriesQuery.data ?? []) {
      if (category.is_active || (isOwner && archivedView)) {
        byId.set(category.id, category);
      }
    }

    // `/meta` is not available to Staff until BE-ADM-01; categories already
    // visible in the rows still make the filter usable.
    for (const product of products) {
      if (product.category && !byId.has(product.category.id)) {
        byId.set(product.category.id, { ...product.category, is_active: true });
      }
    }

    if (effectiveQuery.category !== "all" && !byId.has(effectiveQuery.category)) {
      byId.set(effectiveQuery.category, {
        id: effectiveQuery.category,
        name: "Selected category",
        is_active: true,
      });
    }

    return Array.from(byId.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
  }, [
    categoriesQuery.data,
    effectiveQuery.category,
    effectiveQuery.includeArchived,
    effectiveQuery.stock,
    isOwner,
    products,
  ]);

  const archivedView = effectiveQuery.stock === "archived";
  const filtersActive = hasActiveFilters(effectiveQuery);
  const showPageEmpty = Boolean(meta && meta.total > 0 && products.length === 0);
  const showEmpty = Boolean(meta && meta.total === 0) || showPageEmpty;
  const emptyKind = showPageEmpty ? "page" : emptyKindFor(effectiveQuery);

  function clearSearch() {
    applyQuery({ q: "" }, { resetPage: true });
    setSearchText("");
  }

  function emptyAction() {
    if (showPageEmpty) {
      return (
        <Button onClick={() => handlePage(1)} variant="secondary">
          Go to first page
        </Button>
      );
    }

    if (emptyKind === "search") {
      return (
        <Button onClick={clearSearch} variant="secondary">
          Clear search
        </Button>
      );
    }

    if (emptyKind === "none") {
      return isOwner ? (
        <Button asChild>
          <Link href="/inventory/new">Add your first product</Link>
        </Button>
      ) : undefined;
    }

    return (
      <Button
        onClick={() => applyQuery({ category: "all", stock: "all" }, { resetPage: true })}
        variant="secondary"
      >
        Show all products
      </Button>
    );
  }

  const columnCount = isOwner ? 8 : 7;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
          <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
            Inventory
          </h1>
          <p className="max-w-2xl text-body text-ink-muted">
            Find a product quickly, check its stock at a glance and open it for the full history.
          </p>
        </div>

        {isOwner ? (
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <Button
              aria-describedby="export-csv-note"
              className="h-11 w-full sm:h-10 sm:w-auto"
              disabled
              title="CSV export arrives with BE-ADM-03"
              variant="secondary"
            >
              Export CSV
            </Button>
            <Button asChild className="h-11 w-full sm:h-10 sm:w-auto">
              <Link href="/inventory/new">
                <Plus aria-hidden="true" className="size-4" />
                Add product
              </Link>
            </Button>
            <span className="sr-only" id="export-csv-note">
              CSV export is coming in a later ticket.
            </span>
          </div>
        ) : null}
      </header>

      <SummaryStrip
        archivedView={archivedView}
        filteredTotal={filtersActive ? meta?.total : undefined}
        includeArchived={effectiveQuery.includeArchived}
        isOwner={isOwner}
        loading={isInitialLoading}
        summary={summary}
      />

      <div className="flex min-w-0 flex-col gap-2">
        <InventoryToolbar
          categories={categoryOptions}
          categoriesLoading={categoriesQuery.isPending}
          isOwner={isOwner}
          onApply={handleApply}
          onSearch={handleSearch}
          onSearchTextChange={setSearchText}
          query={effectiveQuery}
          searchText={searchText}
          searching={productsQuery.isFetching}
        />
        {notice ? (
          <p className="text-helper text-ink-muted" role="status">
            {notice}
          </p>
        ) : null}
      </div>

      <p aria-live="polite" className="sr-only" role="status">
        {announcement}
      </p>

      {isInitialLoading ? (
        <InventoryLoadingState
          active
          columnCount={columnCount}
          onRetry={() => void productsQuery.refetch()}
        />
      ) : productsQuery.isError && !data ? (
        <InventoryErrorState
          error={productsQuery.error}
          onRetry={() => void productsQuery.refetch()}
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {productsQuery.isError ? (
            <Card className="border-terracotta-600/40 p-3" role="alert">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-small text-ink">
                  The list couldn&apos;t refresh. Showing the last results.
                </p>
                <Button onClick={() => void productsQuery.refetch()} size="sm" variant="secondary">
                  Retry
                </Button>
              </div>
            </Card>
          ) : null}

          {showEmpty ? (
            <InventoryEmptyState
              action={emptyAction()}
              description={
                emptyKind === "none" && !isOwner
                  ? "Ask the owner to add products to the inventory."
                  : undefined
              }
              kind={emptyKind}
              query={effectiveQuery.q}
            />
          ) : (
            <Card className="overflow-hidden">
              {productsQuery.isFetching ? (
                <div
                  aria-hidden="true"
                  className="h-0.5 w-full overflow-hidden bg-sage-100"
                  data-testid="inventory-refetch-bar"
                >
                  <div className="h-full w-1/3 animate-pulse bg-sage-600" />
                </div>
              ) : null}
              <InventoryTable
                isOwner={isOwner}
                onSort={handleSort}
                products={products}
                role={role}
                sort={effectiveQuery.sort}
              />
              <Pagination
                onPageChange={handlePage}
                onPageSizeChange={handlePageSize}
                page={effectiveQuery.page}
                pageSize={effectiveQuery.size}
                total={meta?.total ?? 0}
              />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
