"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatPaise } from "@/lib/format";
import { messageForError, requestIdForError } from "./errors";
import {
  addProductToCart,
  applyProductIssues,
  applyStockConflicts,
  buildSaleCreateInput,
  cartIssues,
  cartIsValid,
  cartTotals,
  changeLineQuantity,
  createClientReference,
  mergeDuplicateLines,
  needsConfirmation,
  normaliseLinePrice,
  removeLine,
  setLinePriceText,
  setLineQuantity,
  validateCustomerName,
  validateCustomerPhone,
  validateNote,
  type CartLine,
  type StockConflictItem,
} from "./entry";
import {
  formatSaleDateTimeLabel,
  isFutureSale,
  istToday,
  nowInBusinessTime,
  saleSoldAt,
} from "./dates";
import { saleEntryQueryKeys, useCreateSale, useSalePaymentMethods } from "./hooks";
import type { SaleEntryProduct } from "./types";
import { ConfirmSaleDialog } from "./components/confirm-sale-dialog";
import { DiscardSaleDialog } from "./components/discard-sale-dialog";
import { SALE_SEARCH_INPUT_ID, ProductPicker } from "./components/product-picker";
import { SaleCart, saleLineDomId } from "./components/sale-cart";
import {
  ColdStartBanner,
  SaleEntrySuccess,
  SubmitErrorBanner,
} from "./components/sale-entry-states";
import { SaleSummaryPanel } from "./components/sale-summary-panel";

const LAST_PAYMENT_KEY = "retro-chibi:last-payment-method";
const SUCCESS_NOTICE =
  "Sale recorded. The cart has been cleared and a new client reference is ready.";

function readLastPayment(): string | null {
  try {
    return window.localStorage.getItem(LAST_PAYMENT_KEY);
  } catch {
    return null;
  }
}

function rememberPayment(id: string): void {
  try {
    window.localStorage.setItem(LAST_PAYMENT_KEY, id);
  } catch {
    // Preferences are optional; private mode can refuse writes.
  }
}

interface SubmitFailure {
  message: string;
  requestId: string | null;
  coldStart: boolean;
  retryable: boolean;
}

interface SuccessSale {
  id: string;
  saleCode: string | null;
  totalPaise: number | null;
}

function stockItemsFrom(details: unknown): StockConflictItem[] {
  if (typeof details !== "object" || details === null) {
    return [];
  }

  const items = (details as { items?: unknown }).items;
  return Array.isArray(items) ? (items as StockConflictItem[]) : [];
}

function productIdsFrom(details: unknown): string[] {
  if (typeof details !== "object" || details === null) {
    return [];
  }

  const payload = details as { items?: unknown; product_ids?: unknown };
  const ids = new Set<string>();

  if (Array.isArray(payload.product_ids)) {
    for (const id of payload.product_ids) {
      if (typeof id === "string") {
        ids.add(id);
      }
    }
  }

  if (Array.isArray(payload.items)) {
    for (const item of payload.items) {
      if (typeof item === "object" && item !== null) {
        const productId = (item as { product_id?: unknown }).product_id;
        if (typeof productId === "string") {
          ids.add(productId);
        }
      }
    }
  }

  return [...ids];
}

/**
 * `/sales/new` (08-screens/06-sale-entry.md). The cart is the primary
 * workspace; the summary holds payment, optional customer, business date/time,
 * the note and the submit action. The server is authoritative for totals.
 */
export function SaleEntryPage() {
  const { api, user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isOwner = user?.role === "owner";

  const [cart, setCart] = useState<CartLine[]>([]);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const flashTimerRef = useRef<number | undefined>(undefined);

  const [clientReference, setClientReference] = useState(createClientReference);
  const [mobileStep, setMobileStep] = useState<"select" | "review">("select");

  const paymentsQuery = useSalePaymentMethods(api, Boolean(isOwner), {
    enabled: Boolean(user),
  });
  const [lastUsedPaymentId] = useState<string | null>(() => readLastPayment());
  const [paymentChoice, setPaymentChoice] = useState<string | null>(null);
  const [paymentBlocked, setPaymentBlocked] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");

  const initialNow = useMemo(() => nowInBusinessTime(), []);
  const [today] = useState(() => istToday());
  const [date, setDate] = useState(initialNow.date);
  const [time, setTime] = useState(initialNow.time);
  const [dateError, setDateError] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitFailure, setSubmitFailure] = useState<SubmitFailure | null>(null);
  const [success, setSuccess] = useState<SuccessSale | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [pendingBack, setPendingBack] = useState(false);
  const bypassGuardRef = useRef(false);
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  const createSaleMutation = useCreateSale(api);
  const submitting = createSaleMutation.isPending;

  const activePayments = useMemo(
    () => (paymentsQuery.data ?? []).filter((method) => method.is_active !== false),
    [paymentsQuery.data],
  );
  const preferredPaymentId = paymentChoice ?? lastUsedPaymentId;
  const payment =
    activePayments.find((method) => method.id === preferredPaymentId) ?? activePayments[0];
  const paymentId = paymentBlocked ? "" : (payment?.id ?? "");
  const paymentName = payment?.name ?? "";

  const totals = useMemo(() => cartTotals(cart, Boolean(isOwner)), [cart, isOwner]);
  const issues = useMemo(() => cartIssues(cart), [cart]);
  const nameError = validateCustomerName(customerName);
  const phoneError = validateCustomerPhone(customerPhone);
  const noteError = validateNote(note);
  const backdated = date !== today;

  const liveDateError = !saleSoldAt(date, time)
    ? "Choose a valid date and time."
    : date > today || isFutureSale(date, time)
      ? "Sales cannot be dated in the future."
      : null;
  const effectiveDateError = dateError ?? liveDateError;

  const confirmationRequired = needsConfirmation({
    totalPaise: totals.totalPaise,
    overrideCount: totals.overrideCount,
    backdated,
  });

  const formValid =
    cartIsValid(cart) &&
    Boolean(paymentId) &&
    !effectiveDateError &&
    !nameError &&
    !phoneError &&
    !noteError &&
    !paymentsQuery.isPending &&
    !paymentsQuery.isError;

  const canSubmit = formValid && !submitting;
  const metaLoading = paymentsQuery.isPending;
  const paymentsError = paymentsQuery.isError
    ? messageForError(paymentsQuery.error, "Couldn't load payment methods.")
    : null;

  useEffect(
    () => () => {
      if (flashTimerRef.current) {
        window.clearTimeout(flashTimerRef.current);
      }
    },
    [],
  );

  // Unsaved guard: intercept internal links, browser back and page unload while
  // the cart is non-empty (08-screens/06-sale-entry.md §8).
  useEffect(() => {
    if (cart.length === 0 || success || bypassGuardRef.current) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    function handleLinkClick(event: MouseEvent) {
      if (!(event.target instanceof Element)) {
        return;
      }

      const anchor = event.target.closest("a[href]");

      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.target === "_blank" ||
        bypassGuardRef.current
      ) {
        return;
      }

      const href = anchor.getAttribute("href");

      if (!href || href.startsWith("#")) {
        return;
      }

      const url = new URL(href, window.location.href);

      if (url.origin !== window.location.origin) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setPendingBack(false);
      setPendingHref(`${url.pathname}${url.search}`);
    }

    function handlePopState() {
      window.history.pushState(null, "", window.location.href);
      setPendingHref(null);
      setPendingBack(true);
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleLinkClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleLinkClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [cart.length, success]);

  function flash(productId: string) {
    setFlashId(productId);

    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }

    flashTimerRef.current = window.setTimeout(() => setFlashId(null), 1_200);
  }

  function focusAfterPaint(element: HTMLElement | null) {
    window.setTimeout(() => element?.focus(), 0);
  }

  function clearSubmitFailure() {
    setSubmitFailure(null);
  }

  function handleAdd(product: SaleEntryProduct) {
    const result = addProductToCart(cart, product);
    setCart(result.cart);
    setNotice(result.message);

    if (result.flashId) {
      flash(result.flashId);
    }
  }

  function handleQuantityChange(productId: string, value: string) {
    setCart((current) => setLineQuantity(current, productId, value));
    setNotice(null);
    clearSubmitFailure();
  }

  function handleQuantityStep(productId: string, delta: number) {
    setCart((current) => changeLineQuantity(current, productId, delta));
    setNotice(null);
    clearSubmitFailure();
  }

  function handlePriceChange(productId: string, value: string) {
    setCart((current) => setLinePriceText(current, productId, value));
    setNotice(null);
    clearSubmitFailure();
  }

  function handlePriceBlur(productId: string) {
    setCart((current) => normaliseLinePrice(current, productId));
  }

  function handleRemove(productId: string) {
    setCart((current) => removeLine(current, productId));
    setNotice(null);
    clearSubmitFailure();
  }

  function handleQuantityEnter() {
    setMobileStep("select");
    window.setTimeout(() => document.getElementById(SALE_SEARCH_INPUT_ID)?.focus(), 0);
  }

  function handleDateChange(value: string) {
    setDate(value);
    setDateError(null);
    clearSubmitFailure();
  }

  function handleTimeChange(value: string) {
    setTime(value);
    setDateError(null);
    clearSubmitFailure();
  }

  function handleNow() {
    const current = nowInBusinessTime();
    setDate(current.date);
    setTime(current.time);
    setDateError(null);
    clearSubmitFailure();
  }

  function handlePaymentChange(value: string) {
    setPaymentChoice(value);
    setPaymentBlocked(false);
    clearSubmitFailure();
  }

  async function postSale() {
    const soldAt = saleSoldAt(date, time);

    if (!soldAt) {
      setDateError("Choose a valid date and time.");
      setConfirmOpen(false);
      return;
    }

    const submittedTotal = totals.totalPaise;
    const input = buildSaleCreateInput({
      cart,
      clientReference,
      soldAt,
      paymentMethodId: paymentId,
      customerName,
      customerPhone,
      note,
    });

    try {
      const created = await createSaleMutation.mutateAsync(input);

      rememberPayment(paymentId);
      setConfirmOpen(false);
      setSubmitFailure(null);
      setSuccess({
        id: created.id,
        saleCode: created.sale_code ?? null,
        totalPaise: typeof created.total_paise === "number" ? created.total_paise : submittedTotal,
      });
      bypassGuardRef.current = true;
      setCart([]);
      setFlashId(null);
      setNotice(null);
      setClientReference(createClientReference());
      setCustomerName("");
      setCustomerPhone("");
      setNote("");
      setPaymentChoice(null);
      setPaymentBlocked(false);
      setMobileStep("select");
      const current = nowInBusinessTime();
      setDate(current.date);
      setTime(current.time);
      setDateError(null);
    } catch (error) {
      setConfirmOpen(false);
      handleSubmitFailure(error);
    }
  }

  function handleSubmitFailure(error: unknown) {
    const requestId = requestIdForError(error);

    if (!(error instanceof ApiError)) {
      setSubmitFailure({
        message: messageForError(error, "Couldn't record the sale. Your cart is safe."),
        requestId,
        coldStart: false,
        retryable: true,
      });
      return;
    }

    switch (error.code) {
      case "INSUFFICIENT_STOCK": {
        const stockItems = stockItemsFrom(error.details);
        const firstProductId = stockItems.find(
          (item) => typeof item.product_id === "string",
        )?.product_id;
        setCart((current) => applyStockConflicts(current, stockItems));
        setSubmitFailure({
          message:
            "Some items sold out before this sale could be saved. Adjust the highlighted lines and try again.",
          requestId,
          coldStart: false,
          retryable: false,
        });
        setMobileStep("review");
        void queryClient.invalidateQueries({ queryKey: saleEntryQueryKeys.products });

        if (typeof firstProductId === "string") {
          focusAfterPaint(document.getElementById(saleLineDomId(firstProductId)));
        } else {
          focusAfterPaint(errorSummaryRef.current);
        }
        return;
      }

      case "PRODUCT_ARCHIVED": {
        const ids = productIdsFrom(error.details);
        setCart((current) =>
          applyProductIssues(current, ids, "This product is no longer available for sale."),
        );
        setSubmitFailure({
          message: "One or more products are no longer available. Remove the highlighted lines.",
          requestId,
          coldStart: false,
          retryable: false,
        });
        setMobileStep("review");
        focusAfterPaint(
          ids[0] ? document.getElementById(saleLineDomId(ids[0])) : errorSummaryRef.current,
        );
        return;
      }

      case "NOT_FOUND": {
        const ids = productIdsFrom(error.details);
        setCart((current) =>
          applyProductIssues(current, ids, "This product no longer exists. Remove this line."),
        );
        setSubmitFailure({
          message: "One or more products no longer exist. Remove the highlighted lines.",
          requestId,
          coldStart: false,
          retryable: false,
        });
        setMobileStep("review");
        return;
      }

      case "FUTURE_SALE_DATE":
        setDateError("Sales cannot be dated in the future.");
        setSubmitFailure(null);
        focusAfterPaint(document.getElementById("sale-date"));
        return;

      case "INVALID_PAYMENT_METHOD":
        setPaymentBlocked(true);
        setSubmitFailure({
          message: "That payment method is no longer available. Choose another one.",
          requestId,
          coldStart: false,
          retryable: false,
        });
        void paymentsQuery.refetch();
        return;

      case "DUPLICATE_PRODUCT_LINE":
        setCart((current) => mergeDuplicateLines(current));
        setNotice("Duplicate product lines were merged. Review the cart and record again.");
        setSubmitFailure(null);
        return;

      case "IDEMPOTENCY_CONFLICT":
        console.warn("[sales] client reference conflict", { clientReference });
        setSubmitFailure({
          message: "This sale could not be recorded. Refresh and try again.",
          requestId,
          coldStart: false,
          retryable: false,
        });
        return;

      default:
        break;
    }

    if (error.status === 403) {
      setSubmitFailure({
        message: "You don't have access to record sales.",
        requestId,
        coldStart: false,
        retryable: false,
      });
      return;
    }

    if (error.status === 401) {
      setSubmitFailure({
        message: "Your session expired. Sign in again — your cart stays in this tab.",
        requestId,
        coldStart: false,
        retryable: false,
      });
      return;
    }

    if (
      error.status === 0 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    ) {
      setSubmitFailure({
        message: "The server could not be reached. Your cart is safe.",
        requestId,
        coldStart: true,
        retryable: true,
      });
      return;
    }

    setSubmitFailure({
      message: error.message || "Couldn't record the sale. Your cart is safe.",
      requestId,
      coldStart: false,
      retryable: true,
    });
  }

  function requestSubmit() {
    if (!canSubmit || submitting) {
      return;
    }

    if (confirmationRequired) {
      setConfirmOpen(true);
      return;
    }

    void postSale();
  }

  function requestLeave(href: string) {
    if (cart.length > 0 && !success) {
      setPendingBack(false);
      setPendingHref(href);
      return;
    }

    router.push(href);
  }

  function confirmDiscard() {
    const href = pendingHref ?? "/sales";
    bypassGuardRef.current = true;
    setCart([]);
    setPendingHref(null);

    if (pendingBack) {
      setPendingBack(false);
      router.back();
      return;
    }

    router.push(href);
  }

  function handleRecordAnother() {
    bypassGuardRef.current = false;
    setSuccess(null);
    setMobileStep("select");
    clearSubmitFailure();
    const current = nowInBusinessTime();
    setDate(current.date);
    setTime(current.time);
    window.setTimeout(() => document.getElementById(SALE_SEARCH_INPUT_ID)?.focus(), 0);
  }

  return (
    <div className="flex min-w-0 flex-col gap-5 pb-28 md:pb-0">
      <header className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <Button className="-ml-2 h-11" onClick={() => requestLeave("/sales")} variant="ghost">
            <ChevronLeft aria-hidden="true" className="size-4" />
            Cancel
          </Button>

          <Button
            className="hidden h-10 lg:inline-flex"
            data-testid="header-record-sale"
            disabled={!canSubmit && !success}
            loading={submitting}
            onClick={requestSubmit}
          >
            {submitting ? "Recording…" : "Record sale"}
          </Button>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
          <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
            New sale
          </h1>
          <p className="max-w-2xl text-body text-ink-muted">
            Search products, edit quantities and prices, then record the sale. Stock is deducted
            when the sale is saved.
          </p>
        </div>
      </header>

      <p aria-live="polite" className="sr-only" role="status">
        {success ? SUCCESS_NOTICE : ""}
      </p>

      {submitFailure ? (
        submitFailure.coldStart ? (
          <ColdStartBanner onRetry={() => void postSale()} retrying={submitting} />
        ) : (
          <SubmitErrorBanner
            message={submitFailure.message}
            onRetry={submitFailure.retryable ? () => void postSale() : undefined}
            requestId={submitFailure.requestId}
            retrying={submitting}
          />
        )
      ) : null}

      {success ? (
        <SaleEntrySuccess onRecordAnother={handleRecordAnother} sale={success} />
      ) : (
        <>
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
            <div
              className={cn(
                "flex min-w-0 flex-col gap-4",
                mobileStep === "review" && "hidden md:flex",
              )}
              data-testid="entry-cart-column"
            >
              <Card className="p-4 sm:p-5">
                <ProductPicker
                  api={api}
                  disabled={submitting}
                  isOwner={Boolean(isOwner)}
                  loading={metaLoading}
                  onAdd={handleAdd}
                />
              </Card>

              {notice ? (
                <p
                  className="rounded-md border border-ochre-600/40 bg-ochre-100/60 px-3 py-2 text-small text-ink"
                  role="status"
                >
                  {notice}
                </p>
              ) : null}

              <SaleCart
                cart={cart}
                disabled={submitting}
                errorSummaryRef={errorSummaryRef}
                flashId={flashId}
                isOwner={Boolean(isOwner)}
                issues={issues}
                onPriceBlur={handlePriceBlur}
                onPriceChange={handlePriceChange}
                onQuantityChange={handleQuantityChange}
                onQuantityEnter={handleQuantityEnter}
                onQuantityStep={handleQuantityStep}
                onRemove={handleRemove}
              />
            </div>

            <div
              className={cn(
                "flex min-w-0 flex-col gap-4",
                mobileStep === "select" && "hidden md:flex",
              )}
              data-testid="entry-summary-column"
            >
              <div className="lg:sticky lg:top-24">
                <SaleSummaryPanel
                  customerName={customerName}
                  customerPhone={customerPhone}
                  date={date}
                  dateError={effectiveDateError}
                  isOwner={Boolean(isOwner)}
                  locked={submitting || metaLoading}
                  nameError={nameError}
                  note={note}
                  noteError={noteError}
                  onCustomerNameChange={(value) => setCustomerName(value)}
                  onCustomerPhoneChange={(value) => setCustomerPhone(value)}
                  onDateChange={handleDateChange}
                  onNoteChange={setNote}
                  onNow={handleNow}
                  onPaymentChange={handlePaymentChange}
                  onRetryPayments={() => void paymentsQuery.refetch()}
                  onSubmit={requestSubmit}
                  onTimeChange={handleTimeChange}
                  payments={activePayments}
                  paymentsError={paymentsError}
                  paymentsLoading={metaLoading}
                  paymentId={paymentId}
                  phoneError={phoneError}
                  submitDisabled={!formValid}
                  submitting={submitting}
                  time={time}
                  today={today}
                  totals={totals}
                />
              </div>
            </div>
          </div>

          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-dialog md:hidden">
            {mobileStep === "select" ? (
              <Button
                className="h-12 w-full"
                disabled={cart.length === 0 || submitting}
                onClick={() => setMobileStep("review")}
              >
                Review sale · {totals.items} {totals.items === 1 ? "item" : "items"} ·{" "}
                {formatPaise(totals.totalPaise)}
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                <Button
                  className="h-10 w-full"
                  disabled={submitting}
                  onClick={() => setMobileStep("select")}
                  variant="ghost"
                >
                  Add more products
                </Button>
                <Button
                  className="h-12 w-full"
                  data-testid="mobile-record-sale"
                  disabled={!canSubmit}
                  loading={submitting}
                  onClick={requestSubmit}
                >
                  {submitting ? "Recording…" : `Record sale · ${formatPaise(totals.totalPaise)}`}
                </Button>
              </div>
            )}
          </div>
        </>
      )}

      <ConfirmSaleDialog
        dateLabel={formatSaleDateTimeLabel(date, time)}
        onConfirm={() => void postSale()}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        paymentName={paymentName}
        submitting={submitting}
        totals={totals}
      />

      <DiscardSaleDialog
        onDiscard={confirmDiscard}
        onOpenChange={(open) => {
          if (!open) {
            setPendingHref(null);
            setPendingBack(false);
          }
        }}
        open={pendingHref !== null || pendingBack}
      />
    </div>
  );
}
