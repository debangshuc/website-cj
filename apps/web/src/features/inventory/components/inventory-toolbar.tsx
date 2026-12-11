"use client";

import { SlidersHorizontal } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import type { InventoryCategoryOption } from "../api";
import { SORT_OPTIONS, STOCK_FILTER_OPTIONS } from "../query";
import type { InventoryQuery } from "../types";

type FilterPatch = Pick<InventoryQuery, "category" | "stock" | "sort" | "includeArchived">;

export interface InventoryToolbarProps {
  query: InventoryQuery;
  isOwner: boolean;
  categories: InventoryCategoryOption[];
  categoriesLoading: boolean;
  searchText: string;
  searching: boolean;
  onSearchTextChange: (value: string) => void;
  onSearch: (value: string) => void;
  onApply: (patch: Partial<InventoryQuery>) => void;
}

function categoryItems(categories: InventoryCategoryOption[], selected: string): SelectItem[] {
  const items: SelectItem[] = [{ value: "all", label: "All categories" }];
  const seen = new Set<string>();

  for (const category of categories) {
    if (seen.has(category.id)) {
      continue;
    }

    seen.add(category.id);
    items.push({
      value: category.id,
      label: category.is_active ? category.name : `${category.name} (inactive)`,
    });
  }

  if (selected !== "all" && !seen.has(selected)) {
    items.push({ value: selected, label: "Selected category" });
  }

  return items;
}

function stockItems(isOwner: boolean): SelectItem[] {
  return STOCK_FILTER_OPTIONS.filter((option) => option.value !== "archived" || isOwner).map(
    (option) => ({ value: option.value, label: option.label }),
  );
}

function sortItems(): SelectItem[] {
  return SORT_OPTIONS.map((option) => ({ value: option.value, label: option.label }));
}

function activeFilterCount(query: InventoryQuery): number {
  return (
    (query.category !== "all" ? 1 : 0) +
    (query.stock !== "all" ? 1 : 0) +
    (query.sort !== "name_asc" ? 1 : 0) +
    (query.includeArchived ? 1 : 0)
  );
}

/**
 * Search stays visible on every width. Category/stock/sort are inline from
 * 768 px and move into a focus-trapped bottom sheet on mobile
 * (08-screens/03-inventory.md §4).
 */
export function InventoryToolbar({
  query,
  isOwner,
  categories,
  categoriesLoading,
  searchText,
  searching,
  onSearchTextChange,
  onSearch,
  onApply,
}: InventoryToolbarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<FilterPatch>({
    category: query.category,
    stock: query.stock,
    sort: query.sort,
    includeArchived: query.includeArchived,
  });

  const filterCount = activeFilterCount(query);
  const items = categoryItems(categories, query.category);

  function openSheet() {
    setDraft({
      category: query.category,
      stock: query.stock,
      sort: query.sort,
      includeArchived: query.includeArchived,
    });
    setSheetOpen(true);
  }

  function resetDraft() {
    setDraft({ category: "all", stock: "all", sort: "name_asc", includeArchived: false });
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <SearchInput
          className="min-w-0 flex-1"
          focusShortcut
          label="Search products"
          loading={searching}
          onChange={onSearchTextChange}
          onSearch={onSearch}
          placeholder="Search products by name or SKU"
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

      <div className="hidden min-w-0 flex-wrap items-end gap-2 md:flex">
        <Select
          className="w-52"
          disabled={categoriesLoading}
          hideLabel
          items={items}
          label="Category"
          onValueChange={(value) => onApply({ category: value })}
          value={query.category}
        />
        <Select
          className="w-40"
          hideLabel
          items={stockItems(isOwner)}
          label="Stock"
          onValueChange={(value) => onApply({ stock: value as InventoryQuery["stock"] })}
          value={query.stock}
        />
        <Select
          className="w-52"
          hideLabel
          items={sortItems()}
          label="Sort"
          onValueChange={(value) => onApply({ sort: value as InventoryQuery["sort"] })}
          value={query.sort}
        />

        {isOwner ? (
          <Button
            aria-pressed={query.includeArchived}
            className={query.includeArchived ? "h-11 bg-sage-50 text-ink md:h-10" : "h-11 md:h-10"}
            onClick={() => onApply({ includeArchived: !query.includeArchived })}
            variant="ghost"
          >
            Show archived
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
              Narrow the list by category, stock, sort order and archived products.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-4">
            <Select
              disabled={categoriesLoading}
              items={items}
              label="Category"
              onValueChange={(value) => setDraft((current) => ({ ...current, category: value }))}
              value={draft.category}
            />
            <Select
              items={stockItems(isOwner)}
              label="Stock"
              onValueChange={(value) =>
                setDraft((current) => ({
                  ...current,
                  stock: value as InventoryQuery["stock"],
                }))
              }
              value={draft.stock}
            />
            <Select
              items={sortItems()}
              label="Sort"
              onValueChange={(value) =>
                setDraft((current) => ({
                  ...current,
                  sort: value as InventoryQuery["sort"],
                }))
              }
              value={draft.sort}
            />
            {isOwner ? (
              <Switch
                checked={draft.includeArchived}
                hint="Archived products stay visible until you hide them again."
                label="Include archived"
                onCheckedChange={(checked) =>
                  setDraft((current) => ({ ...current, includeArchived: checked }))
                }
              />
            ) : null}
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
