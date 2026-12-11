"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { useAuth } from "@/features/auth/use-auth";
import { istToday, presetRange } from "./dates";
import {
  buildSalesHref,
  normaliseSalesQuery,
  parseSalesQuery,
  rangeSummaryLabel,
  sanitiseSalesQueryForRole,
  sortLabel,
} from "./query";
import { useSalePaymentMethods, useSalesList } from "./hooks";
import type { SalesQuery } from "./types";
import { SalesSummaryStrip } from "./components/sales-summary";
import {
  SalesEmptyState,
  SalesErrorState,
  SalesLoadingState,
  type SalesEmptyKind,
} from "./components/sales-states";
import { SalesTable } from "./components/sales-table";
import { SalesToolbar } from "./components/sales-toolbar";

function hrefKey(href: string): string {
  const index = href.indexOf("?");
  return index >= 0 ? href.slice(index + 1) : "";
}

/**
 * `/sales` list (08-screens/05-sales.md). Filters, sort and pagination live in
 * the URL; role-aware columns and the summary come from the signed-in profile,
 * never from a client-side preference.
 */
export function SalesListPage() {
  const { api, user } = useAuth();
  const router = useRouter();
  const rawSearchParams = useSearchParams();
  const searchParamsKey = rawSearchParams.toString();

  const isOwner = user?.role === "owner";

  const [today] = useState(() => istToday());
  const [initial] = useState(() => parseSalesQuery(rawSearchParams, today));
  const [query, setQuery] = useState<SalesQuery>(initial.query);
  const [searchText, setSearchText] = useState(initial.query.q);
  const [notice, setNotice] = useState<string | null>(initial.notices[0] ?? null);
  const [announcement, setAnnouncement] = useState("");
  const queryRef = useRef<SalesQuery>(initial.query);
  const lastUrlRef = useRef(searchParamsKey);
  const sizeChangeRef = useRef(false);

  const effectiveQuery = useMemo(() => sanitiseSalesQueryForRole(query, isOwner), [query, isOwner]);

  const salesQuery = useSalesList(api, effectiveQuery, { enabled: Boolean(user) });
  const paymentsQuery = useSalePaymentMethods(api, Boolean(isOwner), { enabled: Boolean(user) });

  const data = salesQuery.data;
  const meta = data?.meta;
  const summary = data?.summary;
  const sales = useMemo(() => data?.data ?? [], [data]);
  const isInitialLoading = salesQuery.isPending && !data;

  // Browser back/forward and deep links can replace the URL while the list is
  // mounted; mirror that into local state once per URL change.
  useEffect(() => {
    if (searchParamsKey === lastUrlRef.current) {
      return;
    }

    lastUrlRef.current = searchParamsKey;
    const parsed = parseSalesQuery(new URLSearchParams(searchParamsKey), today);
    const next = sanitiseSalesQueryForRole(parsed.query, isOwner);
    queryRef.current = next;
    setQuery(next);
    setSearchText(next.q);
    setNotice(parsed.notices[0] ?? null);
  }, [searchParamsKey, isOwner, today]);

  // Staff must never keep the Owner-only profit sort it cannot request.
  useEffect(() => {
    if (!user || isOwner) {
      return;
    }

    const current = queryRef.current;

    if (current.sort !== "profit_desc") {
      return;
    }

    const next = sanitiseSalesQueryForRole(current, false);
    const href = buildSalesHref(next, today);
    queryRef.current = next;
    lastUrlRef.current = hrefKey(href);
    setQuery(next);
    setNotice("Highest profit sorting is only available to the Owner.");
    router.replace(href, { scroll: false });
  }, [isOwner, router, today, user]);

  function applyQuery(patch: Partial<SalesQuery>, options: { resetPage?: boolean } = {}) {
    const merged = { ...queryRef.current, ...patch };

    if (options.resetPage) {
      merged.page = 1;
    }

    const next = sanitiseSalesQueryForRole(normaliseSalesQuery(merged, today), isOwner);
    const currentHref = buildSalesHref(queryRef.current, today);
    const nextHref = buildSalesHref(next, today);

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

  function handleApply(patch: Partial<SalesQuery>) {
    applyQuery(patch, { resetPage: true });

    if (patch.sort) {
      setAnnouncement(`Sorted by ${sortLabel(patch.sort)}`);
    }
  }

  function handleSort(column: "sale" | "total" | "profit") {
    const current = queryRef.current.sort;
    const sort: SalesQuery["sort"] =
      column === "sale"
        ? current === "sold_at_asc"
          ? "sold_at_desc"
          : "sold_at_asc"
        : column === "total"
          ? current === "total_desc"
            ? "sold_at_desc"
            : "total_desc"
          : current === "profit_desc"
            ? "sold_at_desc"
            : "profit_desc";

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
    applyQuery({ size: size as SalesQuery["size"], page: 1 });
    setAnnouncement(`Showing ${size} sales per page`);
  }

  function clearFilters() {
    const defaults = parseSalesQuery(new URLSearchParams(), today).query;
    const href = buildSalesHref(defaults, today);
    queryRef.current = defaults;
    lastUrlRef.current = hrefKey(href);
    setQuery(defaults);
    setSearchText("");
    setNotice(null);
    setAnnouncement("Filters cleared");
    router.replace(href, { scroll: false });
  }

  function clearDates() {
    const range = presetRange("last30", today);
    applyQuery({ from: range.from, to: range.to }, { resetPage: true });
    setAnnouncement("Showing the last 30 days");
  }

  const defaults = parseSalesQuery(new URLSearchParams(), today).query;
  const dateChanged = effectiveQuery.from !== defaults.from || effectiveQuery.to !== defaults.to;
  const otherFilters =
    effectiveQuery.q.length > 0 ||
    effectiveQuery.payment !== "all" ||
    effectiveQuery.status !== "all" ||
    effectiveQuery.product !== "all";

  const showPageEmpty = Boolean(meta && meta.total > 0 && sales.length === 0);
  const showEmpty = Boolean(meta && meta.total === 0) || showPageEmpty;
  const emptyKind: SalesEmptyKind = showPageEmpty
    ? "page"
    : otherFilters
      ? "filters"
      : dateChanged
        ? "range"
        : "none";

  function emptyAction() {
    if (emptyKind === "page") {
      return (
        <Button onClick={() => handlePage(1)} variant="secondary">
          Go to first page
        </Button>
      );
    }

    if (emptyKind === "filters") {
      return (
        <Button onClick={clearFilters} variant="secondary">
          Clear filters
        </Button>
      );
    }

    if (emptyKind === "range") {
      return (
        <Button onClick={clearDates} variant="secondary">
          Clear dates
        </Button>
      );
    }

    return (
      <Button asChild>
        <Link href="/sales/new">Record your first sale</Link>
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
            Sales
          </h1>
          <p className="max-w-2xl text-body text-ink-muted">
            Search every recorded sale, review the period totals and open a sale for its receipt.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
          {isOwner ? (
            <Button
              aria-describedby="sales-export-note"
              className="h-11 w-full sm:h-10 sm:w-auto"
              disabled
              title="CSV export arrives with BE-ADM-03"
              variant="secondary"
            >
              Export CSV
            </Button>
          ) : null}
          <Button asChild className="h-11 w-full sm:h-10 sm:w-auto">
            <Link href="/sales/new">
              <Plus aria-hidden="true" className="size-4" />
              Record sale
            </Link>
          </Button>
          <span className="sr-only" id="sales-export-note">
            CSV export is coming in a later ticket.
          </span>
        </div>
      </header>

      <SalesSummaryStrip
        isOwner={Boolean(isOwner)}
        loading={isInitialLoading}
        range={rangeSummaryLabel(effectiveQuery, today)}
        summary={summary}
      />

      <div className="flex min-w-0 flex-col gap-2">
        <SalesToolbar
          isOwner={Boolean(isOwner)}
          onApply={handleApply}
          onClear={clearFilters}
          onSearch={handleSearch}
          onSearchTextChange={setSearchText}
          payments={paymentsQuery.data ?? []}
          paymentsLoading={paymentsQuery.isPending}
          query={effectiveQuery}
          searchText={searchText}
          searching={salesQuery.isFetching}
          today={today}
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
        <SalesLoadingState columnCount={columnCount} onRetry={() => void salesQuery.refetch()} />
      ) : salesQuery.isError && !data ? (
        <SalesErrorState error={salesQuery.error} onRetry={() => void salesQuery.refetch()} />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          {salesQuery.isError ? (
            <Card className="border-terracotta-600/40 p-3" role="alert">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-small text-ink">
                  The list couldn&apos;t refresh. Showing the last results.
                </p>
                <Button onClick={() => void salesQuery.refetch()} size="sm" variant="secondary">
                  Retry
                </Button>
              </div>
            </Card>
          ) : null}

          {showEmpty ? (
            <SalesEmptyState action={emptyAction()} kind={emptyKind} />
          ) : (
            <Card className="overflow-hidden">
              {salesQuery.isFetching ? (
                <div
                  aria-hidden="true"
                  className="h-0.5 w-full overflow-hidden bg-sage-100"
                  data-testid="sales-refetch-bar"
                >
                  <div className="h-full w-1/3 animate-pulse bg-sage-600" />
                </div>
              ) : null}
              <SalesTable
                isOwner={Boolean(isOwner)}
                onSort={handleSort}
                sales={sales}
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
