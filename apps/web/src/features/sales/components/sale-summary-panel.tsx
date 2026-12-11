"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { formatPaise } from "@/lib/format";
import { MAX_CUSTOMER_NAME, MAX_CUSTOMER_PHONE, MAX_NOTE, type CartTotals } from "../entry";
import type { SalePaymentOption } from "../types";

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

export interface SaleSummaryPanelProps {
  isOwner: boolean;
  totals: CartTotals;
  submitting: boolean;
  locked: boolean;
  payments: SalePaymentOption[];
  paymentsLoading: boolean;
  paymentsError: string | null;
  paymentId: string;
  onPaymentChange: (id: string) => void;
  onRetryPayments: () => void;
  customerName: string;
  customerPhone: string;
  nameError: string | null;
  phoneError: string | null;
  onCustomerNameChange: (value: string) => void;
  onCustomerPhoneChange: (value: string) => void;
  date: string;
  time: string;
  dateError: string | null;
  today: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
  onNow: () => void;
  note: string;
  noteError: string | null;
  onNoteChange: (value: string) => void;
  submitDisabled: boolean;
  onSubmit: () => void;
}

function TotalsRow({
  label,
  value,
  emphasis = false,
  negative = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  negative?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={cn("text-small", emphasis ? "font-semibold text-ink" : "text-ink-muted")}>
        {label}
      </dt>
      <dd
        className={cn(
          "tabular-nums",
          emphasis ? "text-body-strong text-ink" : "text-small text-ink",
          negative && "text-terracotta-600",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Right-hand summary (08-screens/06-sale-entry.md §5–6). Owner-only cost and
 * profit rows are not rendered for Staff at all.
 */
export function SaleSummaryPanel({
  isOwner,
  totals,
  submitting,
  locked,
  payments,
  paymentsLoading,
  paymentsError,
  paymentId,
  onPaymentChange,
  onRetryPayments,
  customerName,
  customerPhone,
  nameError,
  phoneError,
  onCustomerNameChange,
  onCustomerPhoneChange,
  date,
  time,
  dateError,
  today,
  onDateChange,
  onTimeChange,
  onNow,
  note,
  noteError,
  onNoteChange,
  submitDisabled,
  onSubmit,
}: SaleSummaryPanelProps) {
  const noteId = useId();
  const noteErrorId = `${noteId}-error`;
  const announcedTotal = useDebouncedValue(totals.totalPaise, 700);
  const noPayments = !paymentsLoading && payments.length === 0;
  const disabled = locked || submitting;

  return (
    <Card className="flex min-w-0 flex-col gap-5 p-4 sm:p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-h3 text-ink">Sale summary</h2>
        <p className="text-small text-ink-muted tabular-nums">
          {totals.items} {totals.items === 1 ? "item" : "items"} · {totals.units}{" "}
          {totals.units === 1 ? "unit" : "units"}
        </p>
      </div>

      <dl className="flex flex-col gap-2 border-b border-border pb-4">
        <TotalsRow label="Subtotal" value={formatPaise(totals.subtotalPaise)} />
        <TotalsRow emphasis label="Total" value={formatPaise(totals.totalPaise)} />
        {isOwner ? (
          <>
            <TotalsRow
              label="Total cost"
              value={totals.totalCostPaise === null ? "—" : formatPaise(totals.totalCostPaise)}
            />
            <TotalsRow
              label="Gross profit"
              negative={totals.grossProfitPaise !== null && totals.grossProfitPaise < 0}
              value={totals.grossProfitPaise === null ? "—" : formatPaise(totals.grossProfitPaise)}
            />
            <TotalsRow
              label="Gross margin"
              value={totals.grossMarginPct === null ? "—" : `${totals.grossMarginPct.toFixed(1)}%`}
            />
          </>
        ) : null}
      </dl>

      <p aria-live="polite" className="sr-only" role="status">
        {totals.items > 0 ? `Total ${formatPaise(announcedTotal)}` : "Cart is empty"}
      </p>

      <div className="flex flex-col gap-4">
        {paymentsLoading ? (
          <div aria-hidden="true" className="flex flex-col gap-1.5" data-testid="payments-loading">
            <Skeleton className="h-3 w-24" shape="text" />
            <Skeleton className="h-10 w-full" />
            <span className="sr-only">Loading payment methods</span>
          </div>
        ) : paymentsError ? (
          <div className="rounded-md border border-terracotta-600/40 p-3" role="alert">
            <p className="text-small text-ink">{paymentsError}</p>
            <Button className="mt-2" onClick={onRetryPayments} size="sm" variant="secondary">
              Retry
            </Button>
          </div>
        ) : noPayments ? (
          <div className="rounded-md border border-ochre-600/40 bg-ochre-100/50 p-3" role="alert">
            <p className="text-body-strong text-ink">No payment method is available</p>
            <p className="mt-1 text-small text-ink-muted">
              Ask the owner to add one before recording a sale.
            </p>
            {isOwner ? (
              <Link
                className="mt-2 inline-block text-small font-semibold text-sage-700 underline-offset-4 hover:underline"
                href="/settings?tab=payments"
              >
                Add a payment method
              </Link>
            ) : null}
          </div>
        ) : (
          <Select
            disabled={disabled}
            hint="Required. Sales cannot be recorded without an active method."
            items={payments.map((method) => ({ value: method.id, label: method.name }))}
            label="Payment method"
            onValueChange={onPaymentChange}
            placeholder="Choose a payment method"
            triggerClassName="h-11"
            value={paymentId || undefined}
          />
        )}

        <div className="flex flex-col gap-3">
          <p className="text-small font-semibold text-ink-muted">Customer (optional)</p>

          <Input
            autoComplete="off"
            className="h-11"
            disabled={disabled}
            error={nameError ?? undefined}
            label="Name"
            maxLength={MAX_CUSTOMER_NAME}
            onChange={(event) => onCustomerNameChange(event.target.value)}
            placeholder="A. Sharma"
            value={customerName}
          />

          <Input
            autoComplete="off"
            className="h-11"
            disabled={disabled}
            error={phoneError ?? undefined}
            hint="Optional. For walk-in sales, leave blank."
            inputMode="tel"
            label="Phone"
            maxLength={MAX_CUSTOMER_PHONE}
            onChange={(event) => onCustomerPhoneChange(event.target.value)}
            placeholder="98765 43210"
            value={customerPhone}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Input
              className="h-11"
              disabled={disabled}
              error={dateError ?? undefined}
              id="sale-date"
              label="Date"
              max={today}
              onChange={(event) => onDateChange(event.target.value)}
              type="date"
              value={date}
            />
            <Input
              className="h-11"
              containerClassName="sm:w-32"
              disabled={disabled}
              label="Time"
              onChange={(event) => onTimeChange(event.target.value)}
              type="time"
              value={time}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-helper text-ink-muted">
              Past dates are allowed. Future dates are not.
            </p>
            <Button disabled={disabled} onClick={onNow} size="sm" variant="secondary">
              Now
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <label className="text-small font-semibold text-ink-muted" htmlFor={noteId}>
              Note
            </label>
            <span className="text-helper text-ink-muted tabular-nums">
              {note.length} / {MAX_NOTE}
            </span>
          </div>
          <textarea
            aria-describedby={noteError ? noteErrorId : undefined}
            aria-invalid={noteError ? true : undefined}
            className="min-h-20 w-full rounded-md border border-border bg-surface-sunken px-3 py-2.5 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none aria-invalid:border-terracotta-600"
            disabled={disabled}
            id={noteId}
            maxLength={MAX_NOTE}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder="Optional note for this sale"
            rows={3}
            value={note}
          />
          {noteError ? (
            <p className="text-helper text-terracotta-600" id={noteErrorId} role="alert">
              {noteError}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Button
          className="h-12 w-full"
          data-testid="summary-record-sale"
          disabled={submitDisabled || submitting}
          loading={submitting}
          onClick={onSubmit}
          size="lg"
        >
          {submitting ? "Recording…" : "Record sale"}
        </Button>
        <p className="text-helper text-ink-muted">
          Confirmation is requested for totals of ₹10,000 or more, price overrides and backdated
          sales.
        </p>
      </div>
    </Card>
  );
}
