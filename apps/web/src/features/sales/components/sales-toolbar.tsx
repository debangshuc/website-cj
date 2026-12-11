"use client";

import { CalendarDays, SlidersHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SearchInput } from "@/components/ui/search-input";
import { Select, type SelectItem } from "@/components/ui/select";
import { defaultRange, rangeLabel } from "../dates";
import { STATUS_OPTIONS, activeFilterCount, sortOptionsForRole } from "../query";
import type { SalePaymentOption, SalesQuery } from "../types";
import { DateRangeFilter } from "./date-range-filter";
import { ProductFilter } from "./product-filter";

type FilterPatch = Pick<SalesQuery, "from" | "to" | "payment" | "status" | "product" | "sort">;

export interface SalesToolbarProps {
  query: SalesQuery;
  isOwner: boolean;
  today: string;
  searchText: string;
  searching: boolean;
  payments: SalePaymentOption[];
  paymentsLoading: boolean;
  onSearchTextChange: (value: string) => void;
  onSearch: (value: string) => void;
  onApply: (patch: Partial<SalesQuery>) => void;
  onClear: () => void;
}

function paymentItems(payments: SalePaymentOption[], selected: string): SelectItem[] {
  const items: SelectItem[] = [{ value: "all", label: "All payments" }];
  const seen = new Set<string>();

  for (const method of payments) {
    if (seen.has(method.id)) {
      continue;
    }

    seen.add(method.id);
    items.push({
      value: method.id,
      label: method.is_active === false ? `${method.name} (inactive)` : method.name,
    });
  }

  if (selected !== "all" && !seen.has(selected)) {
    items.push({ value: selected, label: "Selected payment method" });
  }

  return items;
}

function draftFromQuery(query: SalesQuery): FilterPatch {
  return {
    from: query.from,
    to: query.to,
    payment: query.payment,
    status: query.status,
    product: query.product,
    sort: query.sort,
  };
}

/**
 * Search stays visible on every width. Filters are inline from 768 px and move
 * into a focus-trapped bottom sheet on mobile, with the active date range kept
 * visible as a chip (08-screens/05-sales.md §3, §9).
 */
export function SalesToolbar({
  query,
  isOwner,
  today,
  searchText,
  searching,
  payments,
  paymentsLoading,
  onSearchTextChange,
  onSearch,
  onApply,
  onClear,
}: SalesToolbarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<FilterPatch>(() => draftFromQuery(query));
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const filterCount = activeFilterCount(query, today);
  const label = rangeLabel(query.from, query.to, today);

  function openSheet() {
    setDraft(draftFromQuery(query));
    setSheetOpen(true);
  }

  function resetDraft() {
    const range = defaultRange(today);
    setDraft({
      from: range.from,
      to: range.to,
      payment: "all",
      status: "all",
      product: "all",
      sort: "sold_at_desc",
    });
  }

  const desktopControls = (
    <>
      <DateRangeFilter
        className="w-44"
        from={query.from}
        onRangeChange={(from, to) => onApply({ from, to })}
        to={query.to}
        today={today}
      />
      <Select
        className="w-44"
        disabled={paymentsLoading}
        hideLabel
        items={paymentItems(payments, query.payment)}
        label="Payment"
        onValueChange={(value) => onApply({ payment: value })}
        value={query.payment}
      />
      <Select
        className="w-40"
        hideLabel
        items={STATUS_OPTIONS}
        label="Status"
        onValueChange={(value) => onApply({ status: value as SalesQuery["status"] })}
        value={query.status}
      />
      <ProductFilter
        className="w-56"
        onChange={(value) => onApply({ product: value })}
        value={query.product}
      />
      <Select
        className="w-48"
        hideLabel
        items={sortOptionsForRole(isOwner)}
        label="Sort"
        onValueChange={(value) => onApply({ sort: value as SalesQuery["sort"] })}
        value={query.sort}
      />
      {filterCount > 0 ? (
        <Button className="h-10" onClick={onClear} variant="ghost">
          Clear filters
        </Button>
      ) : null}
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <SearchInput
          className="min-w-0 flex-1"
          focusShortcut
          label="Search sales"
          loading={searching}
          onChange={onSearchTextChange}
          onSearch={onSearch}
          placeholder="Search sale code, customer or phone"
          value={searchText}
        />

        <Button
          className="h-11 w-full sm:h-10 sm:w-auto md:hidden"
          leadingIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
          onClick={openSheet}
          ref={filtersButtonRef}
          variant="secondary"
        >
          Filters
          {filterCount > 0 ? (
            <span className="ml-1 rounded-full bg-sage-100 px-2 py-0.5 text-helper font-semibold text-sage-700 tabular-nums">
              {filterCount}
              <span className="sr-only"> active</span>
            </span>
          ) : null}
        </Button>
      </div>

      <div className="hidden min-w-0 flex-wrap items-start gap-2 md:flex">{desktopControls}</div>

      <div className="flex items-center gap-2 md:hidden">
        <button
          className="inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full border border-border bg-surface px-3 text-small text-ink"
          onClick={openSheet}
          type="button"
        >
          <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
          <span className="truncate">{label}</span>
        </button>
        {filterCount > 0 ? (
          <Button className="h-9" onClick={onClear} size="sm" variant="ghost">
            Clear filters
          </Button>
        ) : null}
      </div>

      <Dialog onOpenChange={setSheetOpen} open={sheetOpen}>
        <DialogContent
          className="max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            filtersButtonRef.current?.focus();
          }}
          showClose
        >
          <DialogHeader>
            <DialogTitle>Filters</DialogTitle>
            <DialogDescription>
              Narrow sales by date, payment method, status, product and sort order.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-4">
            <DateRangeFilter
              from={draft.from}
              onRangeChange={(from, to) => setDraft((current) => ({ ...current, from, to }))}
              to={draft.to}
              today={today}
            />
            <Select
              disabled={paymentsLoading}
              items={paymentItems(payments, draft.payment)}
              label="Payment"
              onValueChange={(value) => setDraft((current) => ({ ...current, payment: value }))}
              value={draft.payment}
            />
            <Select
              items={STATUS_OPTIONS}
              label="Status"
              onValueChange={(value) =>
                setDraft((current) => ({
                  ...current,
                  status: value as SalesQuery["status"],
                }))
              }
              value={draft.status}
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-small font-semibold text-ink-muted">Product</span>
              <ProductFilter
                onChange={(value) => setDraft((current) => ({ ...current, product: value }))}
                value={draft.product}
              />
            </div>
            <Select
              items={sortOptionsForRole(isOwner)}
              label="Sort"
              onValueChange={(value) =>
                setDraft((current) => ({ ...current, sort: value as SalesQuery["sort"] }))
              }
              value={draft.sort}
            />
          </div>

          <DialogFooter>
            <Button onClick={resetDraft} variant="secondary">
              Reset
            </Button>
            <Button
              onClick={() => {
                onApply(draft);
                setSheetOpen(false);
              }}
            >
              Apply filters
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
