"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { formatPaise } from "@/lib/format";
import { isOverridden, type CartIssue, type CartLine } from "../entry";
import { SaleProductImage, StockPill } from "./entry-bits";

export interface SaleCartProps {
  cart: CartLine[];
  isOwner: boolean;
  disabled: boolean;
  flashId: string | null;
  issues: CartIssue[];
  errorSummaryRef: RefObject<HTMLDivElement | null>;
  onPriceChange: (productId: string, value: string) => void;
  onPriceBlur: (productId: string) => void;
  onQuantityChange: (productId: string, value: string) => void;
  onQuantityStep: (productId: string, delta: number) => void;
  onQuantityEnter: () => void;
  onRemove: (productId: string) => void;
}

function lineId(productId: string): string {
  return `sale-line-${productId}`;
}

/** Shared with the page so a stock conflict can focus the affected row. */
export function saleLineDomId(productId: string): string {
  return lineId(productId);
}

function lineHasIssue(line: CartLine): boolean {
  return Boolean(line.stockIssue || line.productIssue || line.priceError);
}

/** Cart list (08-screens/06-sale-entry.md §4). No nested cards inside. */
export function SaleCart({
  cart,
  isOwner,
  disabled,
  flashId,
  issues,
  errorSummaryRef,
  onPriceChange,
  onPriceBlur,
  onQuantityChange,
  onQuantityStep,
  onQuantityEnter,
  onRemove,
}: SaleCartProps) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3">
        <h2 className="text-h3 text-ink" id="sale-cart-title">
          Cart
        </h2>
        <p className="text-small text-ink-muted tabular-nums">
          {cart.length} {cart.length === 1 ? "item" : "items"}
        </p>
      </div>

      {issues.length > 0 ? (
        <div
          aria-labelledby="sale-cart-errors-title"
          className="border-b border-terracotta-600/40 bg-terracotta-100/50 px-4 py-3"
          ref={errorSummaryRef}
          role="alert"
          tabIndex={0}
        >
          <p className="text-body-strong text-ink" id="sale-cart-errors-title">
            Some items need attention
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {issues.map((issue) => (
              <li key={`${issue.productId}-${issue.message}`}>
                <button
                  className="cursor-pointer text-left text-small text-terracotta-600 underline-offset-4 hover:underline"
                  onClick={() => document.getElementById(lineId(issue.productId))?.focus()}
                  type="button"
                >
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {cart.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <p className="text-body-strong text-ink">No items in this sale yet</p>
          <p className="mx-auto mt-1 max-w-sm text-small text-ink-muted">
            Search for a product above to start the cart. Record sale stays disabled until there is
            at least one valid line.
          </p>
        </div>
      ) : (
        <ul aria-labelledby="sale-cart-title" className="divide-y divide-border">
          {cart.map((line) => {
            const invalid = lineHasIssue(line);
            const overridden = isOverridden(line);
            const lineTotal = line.unitPricePaise * line.quantity;
            const lineCost =
              typeof line.unitCostPaise === "number" ? line.unitCostPaise * line.quantity : null;
            const lineProfit = lineCost === null ? null : lineTotal - lineCost;

            return (
              <li
                className={cn(
                  "relative min-w-0 px-4 py-4 transition-colors duration-[var(--duration-hover)]",
                  flashId === line.productId && "bg-ochre-100/60",
                  invalid && "border-l-4 border-l-terracotta-600 bg-terracotta-100/30",
                )}
                data-flash={flashId === line.productId ? "true" : undefined}
                data-invalid={invalid ? "true" : undefined}
                data-testid={`sale-line-${line.productId}`}
                id={lineId(line.productId)}
                key={line.productId}
                tabIndex={-1}
              >
                <div className="flex min-w-0 items-start gap-3 pr-12">
                  <SaleProductImage name={line.name} src={line.imageUrl} />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-strong text-ink">{line.name}</p>
                    <p className="truncate text-small text-ink-muted">{line.sku}</p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <StockPill quantity={line.available} threshold={line.lowStockThreshold} />
                      <span className="text-helper text-ink-muted tabular-nums">
                        {line.available} available
                      </span>
                      {overridden ? <Badge tone="ochre">Overridden</Badge> : null}
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-start">
                  <div className="min-w-0">
                    <label
                      className="text-helper font-semibold text-ink-muted"
                      htmlFor={`sale-price-${line.productId}`}
                    >
                      Unit price
                    </label>
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-small text-ink-muted">
                        ₹
                      </span>
                      <input
                        aria-label={`Unit price for ${line.name}`}
                        aria-invalid={line.priceError ? true : undefined}
                        aria-describedby={
                          line.priceError
                            ? `sale-price-error-${line.productId}`
                            : overridden
                              ? `sale-price-listed-${line.productId}`
                              : undefined
                        }
                        className="h-11 w-full rounded-md border border-border bg-surface-sunken pr-3 pl-8 text-body text-ink tabular-nums shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none aria-invalid:border-terracotta-600"
                        disabled={disabled}
                        id={`sale-price-${line.productId}`}
                        inputMode="decimal"
                        onBlur={() => onPriceBlur(line.productId)}
                        onChange={(event) => onPriceChange(line.productId, event.target.value)}
                        type="text"
                        value={line.priceText}
                      />
                    </div>

                    {line.priceError ? (
                      <p
                        className="mt-1 text-helper text-terracotta-600"
                        id={`sale-price-error-${line.productId}`}
                        role="alert"
                      >
                        {line.priceError}
                      </p>
                    ) : overridden ? (
                      <p
                        className="mt-1 text-helper text-ink-muted"
                        id={`sale-price-listed-${line.productId}`}
                      >
                        Listed {formatPaise(line.listedPricePaise)}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      className="text-helper font-semibold text-ink-muted"
                      htmlFor={`sale-quantity-${line.productId}`}
                    >
                      Quantity
                    </label>
                    <div className="mt-1 inline-flex h-11 items-center overflow-hidden rounded-md border border-border bg-surface-sunken shadow-well">
                      <button
                        aria-label={`Decrease quantity for ${line.name}`}
                        className="inline-flex size-11 cursor-pointer items-center justify-center text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                        disabled={disabled || line.quantity <= 1}
                        onClick={() => onQuantityStep(line.productId, -1)}
                        type="button"
                      >
                        <Minus aria-hidden="true" className="size-4" />
                      </button>

                      <input
                        aria-label={`Quantity for ${line.name}`}
                        className="h-full w-12 border-x border-border bg-transparent text-center text-body text-ink tabular-nums outline-none disabled:cursor-not-allowed"
                        disabled={disabled}
                        id={`sale-quantity-${line.productId}`}
                        inputMode="numeric"
                        onBlur={() => {
                          // Re-commit the current quantity when the field is left empty.
                          onQuantityChange(line.productId, String(line.quantity));
                        }}
                        onChange={(event) => onQuantityChange(line.productId, event.target.value)}
                        onFocus={(event) => event.currentTarget.select()}
                        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            onQuantityEnter();
                          }
                        }}
                        type="text"
                        value={line.quantityText}
                      />

                      <button
                        aria-label={`Increase quantity for ${line.name}`}
                        className="inline-flex size-11 cursor-pointer items-center justify-center text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                        disabled={disabled || line.quantity >= line.available}
                        onClick={() => onQuantityStep(line.productId, 1)}
                        type="button"
                      >
                        <Plus aria-hidden="true" className="size-4" />
                      </button>
                    </div>

                    {line.stockIssue ? (
                      <p className="mt-1 text-helper text-terracotta-600" role="alert">
                        {line.stockIssue.available <= 0
                          ? "Out of stock. Remove this line."
                          : `Only ${line.stockIssue.available} available.`}
                      </p>
                    ) : line.productIssue ? (
                      <p className="mt-1 text-helper text-terracotta-600" role="alert">
                        {line.productIssue}
                      </p>
                    ) : line.quantityWarning ? (
                      <p className="mt-1 text-helper text-ochre-700">{line.quantityWarning}</p>
                    ) : null}
                  </div>

                  <div className="sm:pt-6 sm:text-right">
                    <p className="text-helper text-ink-muted">Line total</p>
                    <p className="text-body-strong text-ink tabular-nums">
                      {formatPaise(lineTotal)}
                    </p>
                    {isOwner && lineProfit !== null ? (
                      <p
                        className={cn(
                          "mt-0.5 text-helper tabular-nums",
                          lineProfit < 0 ? "text-terracotta-600" : "text-ink-muted",
                        )}
                      >
                        Cost {formatPaise(lineCost ?? 0)} · Profit {formatPaise(lineProfit)}
                      </p>
                    ) : null}
                  </div>
                </div>

                <button
                  aria-label={`Remove ${line.name} from sale`}
                  className="absolute top-2 right-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-terracotta-100 hover:text-terracotta-600 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={disabled}
                  onClick={() => onRemove(line.productId)}
                  type="button"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
