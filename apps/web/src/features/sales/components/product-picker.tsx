"use client";

import { LoaderCircle, Plus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ApiClient } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatPaise } from "@/lib/format";
import { useSaleEntryCatalogue, useSaleEntryProducts } from "../hooks";
import type { SaleEntryProduct } from "../types";
import { SaleProductImage, StockPill } from "./entry-bits";

export const SALE_SEARCH_INPUT_ID = "sale-product-search";

export interface ProductPickerProps {
  api: ApiClient;
  disabled: boolean;
  loading?: boolean;
  isOwner: boolean;
  onAdd: (product: SaleEntryProduct) => void;
}

function canAdd(product: SaleEntryProduct): boolean {
  return product.is_active !== false && product.stock_quantity > 0;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  );
}

/**
 * Product search and listbox (08-screens/06-sale-entry.md §3). Search is
 * debounced 300 ms; results stay visible while the next request is in flight.
 * Only out-of-stock/archived rows are disabled, never hidden silently.
 */
export function ProductPicker({
  api,
  disabled,
  loading = false,
  isOwner,
  onAdd,
}: ProductPickerProps) {
  const [searchText, setSearchText] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const searchEnabled = !disabled && !loading;
  const productsQuery = useSaleEntryProducts(api, term, {
    enabled: searchEnabled && term.length > 0,
  });
  const catalogueQuery = useSaleEntryCatalogue(api, { enabled: searchEnabled });

  const results = productsQuery.data ?? [];
  const debouncing = searchText.trim() !== term;
  const searching = debouncing || productsQuery.isFetching;
  const showResults = open && term.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(results.length - 1, 0));
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(searchText.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    if (!searchEnabled) {
      return;
    }

    function onDocumentKeyDown(event: globalThis.KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }

      event.preventDefault();
      setOpen(true);
      inputRef.current?.focus();
    }

    document.addEventListener("keydown", onDocumentKeyDown);
    return () => document.removeEventListener("keydown", onDocumentKeyDown);
  }, [searchEnabled]);

  function focusSearch() {
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function clearSearch() {
    setSearchText("");
    setTerm("");
    setOpen(true);
    setActiveIndex(0);
    inputRef.current?.focus();
  }

  function add(product: SaleEntryProduct) {
    if (!canAdd(product)) {
      return;
    }

    onAdd(product);
    setSearchText("");
    setTerm("");
    setActiveIndex(0);
    setOpen(true);
    focusSearch();
  }

  function moveActive(direction: 1 | -1) {
    if (results.length === 0) {
      return;
    }

    let next = safeActiveIndex;

    for (let step = 0; step < results.length; step += 1) {
      next = (next + direction + results.length) % results.length;

      if (canAdd(results[next])) {
        setActiveIndex(next);
        return;
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      moveActive(event.key === "ArrowDown" ? 1 : -1);
      return;
    }

    if (event.key === "Enter") {
      const product = results[safeActiveIndex];

      if (showResults && product && canAdd(product)) {
        event.preventDefault();
        add(product);
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  }

  const announcement = loading
    ? "Loading products"
    : term.length === 0
      ? ""
      : searching
        ? "Searching products"
        : results.length === 0
          ? `No products match ${term}`
          : `${results.length} product${results.length === 1 ? "" : "s"} found`;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label className="text-small font-semibold text-ink-muted" htmlFor={SALE_SEARCH_INPUT_ID}>
          Find products
        </label>

        <div className="relative">
          <input
            aria-activedescendant={
              showResults && results.length > 0 ? optionId(safeActiveIndex) : undefined
            }
            aria-autocomplete="list"
            aria-controls={showResults && results.length > 0 ? listboxId : undefined}
            aria-describedby="sale-product-search-hint"
            aria-expanded={showResults}
            autoComplete="off"
            className="h-11 w-full rounded-md border border-border bg-surface-sunken pr-10 pl-3 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none"
            disabled={!searchEnabled}
            id={SALE_SEARCH_INPUT_ID}
            onChange={(event) => {
              setSearchText(event.target.value);
              setOpen(true);
              setActiveIndex(0);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder="Search products by name or SKU"
            ref={inputRef}
            role="combobox"
            type="search"
            value={searchText}
          />

          <span className="absolute inset-y-0 right-2 flex items-center">
            {searching ? (
              <span aria-label="Searching" className="px-1" role="status">
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-ink-muted" />
              </span>
            ) : searchText ? (
              <button
                aria-label="Clear search"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-sm text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink"
                onClick={clearSearch}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </span>
        </div>

        <p className="text-helper text-ink-muted" id="sale-product-search-hint">
          Press <kbd className="font-semibold">/</kbd> to search. Up and down to choose, Enter to
          add.
        </p>
      </div>

      <p aria-live="polite" className="sr-only" role="status">
        {announcement}
      </p>

      {loading ? (
        <div
          aria-hidden="true"
          className="flex flex-col gap-2"
          data-testid="product-picker-loading"
        >
          {[0, 1, 2].map((row) => (
            <div className="flex items-center gap-3" key={row}>
              <Skeleton className="size-8 rounded-sm" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
            </div>
          ))}
          <span className="sr-only">Loading products</span>
        </div>
      ) : null}

      {!loading && term.length === 0 ? (
        catalogueQuery.data === false ? (
          <div className="rounded-md border border-dashed border-border bg-bg-subtle p-4">
            <p className="text-body-strong text-ink">No products yet</p>
            {isOwner ? (
              <p className="mt-1 text-small text-ink-muted">
                Add your first product in{" "}
                <Link
                  className="font-semibold text-sage-700 underline-offset-4 hover:underline"
                  href="/inventory"
                >
                  Inventory
                </Link>{" "}
                before recording a sale.
              </p>
            ) : (
              <p className="mt-1 text-small text-ink-muted">
                Ask the owner to add products before recording a sale.
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-border bg-bg-subtle px-4 py-3 text-small text-ink-muted">
            Search by name or SKU to add products.
          </p>
        )
      ) : null}

      {showResults ? (
        <div className="relative">
          {productsQuery.isError ? (
            <div className="rounded-md border border-terracotta-600/40 bg-surface p-3" role="alert">
              <p className="text-small text-ink">Couldn&apos;t load products.</p>
              <Button
                className="mt-2"
                onClick={() => void productsQuery.refetch()}
                size="sm"
                variant="secondary"
              >
                Retry
              </Button>
            </div>
          ) : productsQuery.isFetching && results.length === 0 ? (
            <p className="py-4 text-center text-small text-ink-muted">Searching…</p>
          ) : results.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-bg-subtle p-4">
              <p className="text-small text-ink">No products match “{term}”</p>
              <Button className="mt-2" onClick={clearSearch} size="sm" variant="secondary">
                Clear search
              </Button>
            </div>
          ) : (
            <ul
              aria-label="Product results"
              className="max-h-80 overflow-y-auto rounded-md border border-border bg-surface p-1"
              id={listboxId}
              role="listbox"
            >
              {results.map((product, index) => {
                const addable = canAdd(product);
                const active = index === safeActiveIndex;

                return (
                  <li
                    aria-disabled={addable ? undefined : true}
                    aria-selected={active}
                    className={cn(
                      "flex items-center gap-3 rounded-sm px-2 py-2",
                      addable ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                      active && addable && "bg-sage-50",
                    )}
                    id={optionId(index)}
                    key={product.id}
                    onClick={() => add(product)}
                    onMouseEnter={() => {
                      if (addable) {
                        setActiveIndex(index);
                      }
                    }}
                    role="option"
                  >
                    <SaleProductImage
                      className="size-8"
                      name={product.name}
                      src={product.image_url ?? null}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body-strong text-ink">{product.name}</p>
                      <p className="truncate text-small text-ink-muted">
                        {product.sku ?? "—"} · {formatPaise(product.selling_price_paise)}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <StockPill
                        active={product.is_active !== false}
                        quantity={product.stock_quantity}
                        threshold={product.low_stock_threshold}
                      />
                      <span className="text-helper text-ink-muted tabular-nums">
                        {product.stock_quantity} available
                      </span>
                    </div>

                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-sm text-ink-muted",
                        addable && "bg-sage-100 text-sage-700",
                      )}
                    >
                      <Plus className="size-4" />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
