"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Select } from "./select";

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  className?: string;
  /** Keeps the control pinned to the bottom of a tall table card. */
  sticky?: boolean;
}

type PageToken = number | "ellipsis";

function pageTokens(page: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const middle = [page - 1, page, page + 1].filter((value) => value > 1 && value < totalPages);
  const unique = Array.from(new Set([1, ...middle, totalPages])).sort((a, b) => a - b);

  const tokens: PageToken[] = [];
  unique.forEach((value, index) => {
    const previous = unique[index - 1];
    if (previous !== undefined && value - previous > 1) {
      tokens.push("ellipsis");
    }
    tokens.push(value);
  });

  return tokens;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50],
  className,
  sticky = false,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const rangeStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, total);

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-4 py-3",
        sticky && "sticky bottom-0 z-10",
        className,
      )}
    >
      <p className="text-small text-ink-muted tabular-nums">
        {rangeStart}–{rangeEnd} of {total}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        {onPageSizeChange ? (
          <Select
            className="w-32"
            hideLabel
            items={pageSizeOptions.map((option) => ({
              label: `${option} per page`,
              value: String(option),
            }))}
            label="Rows per page"
            onValueChange={(value) => {
              onPageSizeChange(Number(value));
              onPageChange(1);
            }}
            triggerClassName="h-9"
            value={String(pageSize)}
          />
        ) : null}

        <div className="flex items-center gap-1">
          <Button
            aria-label="Previous page"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            size="sm"
            variant="secondary"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">Previous</span>
          </Button>

          <ul className="flex items-center gap-0.5">
            {pageTokens(safePage, totalPages).map((token, index) =>
              token === "ellipsis" ? (
                <li
                  aria-hidden="true"
                  className="px-1 text-small text-ink-muted"
                  key={`gap-${index}`}
                >
                  …
                </li>
              ) : (
                <li key={token}>
                  <button
                    aria-current={token === safePage ? "page" : undefined}
                    aria-label={`Page ${token}`}
                    className={cn(
                      "inline-flex size-8 cursor-pointer items-center justify-center rounded-sm text-small tabular-nums transition-colors duration-[var(--duration-hover)] hover:bg-sage-50",
                      token === safePage
                        ? "font-semibold text-sage-700"
                        : "text-ink-muted hover:text-ink",
                    )}
                    onClick={() => onPageChange(token)}
                    type="button"
                  >
                    {token}
                  </button>
                </li>
              ),
            )}
          </ul>

          <Button
            aria-label="Next page"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            size="sm"
            variant="secondary"
          >
            <span className="max-sm:sr-only">Next</span>
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>
    </nav>
  );
}
