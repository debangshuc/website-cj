"use client";

import { LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/lib/cn";
import { useSaleProductOption, useSaleProductOptions } from "../hooks";
import type { SaleProductOption } from "../types";

export interface ProductFilterProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Searchable product filter for the sales toolbar (08-screens/05-sales.md §3).
 * The input is the combobox; options are fetched from `GET /products` with a
 * 300 ms debounce and the active option is tracked with
 * `aria-activedescendant` so the list is fully keyboard operable.
 */
export function ProductFilter({ value, onChange, className }: ProductFilterProps) {
  const { api, user } = useAuth();
  const listId = useId();
  const errorId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [lastValue, setLastValue] = useState(value);

  // Selecting or clearing from outside (preset reset, Clear filters) returns
  // the field to its resting label. Adjusting during render avoids a
  // cascading setState-in-effect pass.
  if (lastValue !== value) {
    setLastValue(value);
    setEditing(false);
    setOpen(false);
  }

  const selected = useSaleProductOption(api, value, { enabled: Boolean(user) });
  const optionsQuery = useSaleProductOptions(api, term, user?.role === "owner", {
    enabled: Boolean(user) && open,
  });

  const selectedName = selected.data?.name;
  const displayValue = editing ? text : value === "all" ? "" : (selectedName ?? "Selected product");

  const options: SaleProductOption[] = [
    { id: "all", name: "All products" },
    ...(optionsQuery.data ?? []).filter((option) => option.id !== "all"),
  ];

  // Debounce typing into the server search.
  useEffect(() => {
    if (!open) {
      return;
    }

    const timer = window.setTimeout(() => {
      setTerm(text.trim());
      setActiveIndex(0);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [open, text]);

  function openPanel() {
    setOpen(true);
    setEditing(true);
    setActiveIndex(0);
    setText(value === "all" ? "" : (selectedName ?? ""));
  }

  function closePanel() {
    setOpen(false);
    setEditing(false);
    setText("");
  }

  function select(option: SaleProductOption) {
    onChange(option.id);
    setOpen(false);
    setEditing(false);
    setText("");
    inputRef.current?.focus();
  }

  function clear() {
    onChange("all");
    setText("");
    setEditing(false);
    setOpen(false);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);

      if (!open) {
        openPanel();
        return;
      }

      setActiveIndex((current) => Math.min(current + 1, options.length - 1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();

      if (!open) {
        openPanel();
        return;
      }

      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      if (open && options[activeIndex]) {
        event.preventDefault();
        select(options[activeIndex]);
      }

      return;
    }

    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        closePanel();
      }

      return;
    }

    if (event.key === "Tab") {
      closePanel();
    }
  }

  const activeOption = open ? options[activeIndex] : undefined;
  const activeId = activeOption ? `${listId}-${activeIndex}` : undefined;
  const loading = optionsQuery.isFetching;

  return (
    <div
      className={cn("relative flex w-full flex-col gap-1.5", className)}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          closePanel();
        }
      }}
      ref={containerRef}
    >
      <label className="sr-only" htmlFor={`${listId}-input`}>
        Product
      </label>

      <div className="relative">
        <input
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          aria-controls={open ? listId : undefined}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="Product"
          autoComplete="off"
          className="h-10 w-full rounded-md border border-border bg-surface-sunken px-3 pr-9 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)]"
          id={`${listId}-input`}
          onChange={(event) => {
            setEditing(true);
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={(event) => {
            openPanel();
            event.currentTarget.select();
          }}
          onKeyDown={handleKeyDown}
          placeholder="All products"
          ref={inputRef}
          role="combobox"
          type="text"
          value={displayValue}
        />

        {value !== "all" ? (
          <button
            aria-label="Clear product filter"
            className="absolute inset-y-0 right-2 my-auto inline-flex size-7 cursor-pointer items-center justify-center rounded-sm text-ink-muted hover:bg-sage-50 hover:text-ink"
            onClick={clear}
            type="button"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>

      {open ? (
        <div className="absolute top-full left-0 z-50 mt-1 w-full min-w-56 rounded-md border border-border bg-surface p-1 shadow-dialog">
          {loading ? (
            <p className="flex items-center gap-2 px-2.5 py-2 text-small text-ink-muted">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              Searching products…
            </p>
          ) : null}

          {optionsQuery.isError ? (
            <p className="px-2.5 py-2 text-small text-terracotta-600" id={errorId} role="alert">
              Couldn&apos;t load products. Try again.
            </p>
          ) : null}

          {!loading && !optionsQuery.isError && options.length === 1 && term ? (
            <p className="px-2.5 py-2 text-small text-ink-muted">No products found.</p>
          ) : null}

          <ul aria-label="Products" id={listId} role="listbox">
            {options.map((option, index) => (
              <li
                aria-selected={index === activeIndex}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-body text-ink",
                  index === activeIndex && "bg-sage-50",
                )}
                id={`${listId}-${index}`}
                key={option.id}
                onMouseDown={(event) => {
                  event.preventDefault();
                  select(option);
                }}
                onMouseEnter={() => setActiveIndex(index)}
                role="option"
              >
                <span className="min-w-0 truncate">{option.name}</span>
                {option.sku ? (
                  <span className="shrink-0 text-helper text-ink-muted">{option.sku}</span>
                ) : null}
              </li>
            ))}
          </ul>

          <p className="flex items-center gap-1 px-2.5 pt-1 pb-0.5 text-helper text-ink-muted">
            <Search aria-hidden="true" className="size-3" />
            Type to search, then use arrow keys and Enter.
          </p>
        </div>
      ) : null}
    </div>
  );
}
