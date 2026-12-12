"use client";

import { Ban, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  type ToastTone,
} from "@/components/ui/toast";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/lib/cn";
import { formatDateTime, formatPaise } from "@/lib/format";
import { isSaleNotFound } from "./errors";
import { useSaleDetail } from "./hooks";
import { ReceiptDownloadUnsupportedError } from "./receipt-download";
import { formatMarginPercentValue, isSaleId, saleMarginPercent, saleUnits } from "./sale-detail";
import type { SaleDetail } from "./types";
import { ReceiptDownloadButton } from "./components/receipt-download-button";
import {
  SaleDetailErrorState,
  SaleDetailLoadingState,
  SaleDetailNotFoundState,
  SaleVoidedBanner,
} from "./components/sale-detail-states";
import { SaleItems } from "./components/sale-items";
import { VoidSaleDialog } from "./components/void-sale-dialog";

interface ToastActionMessage {
  label: string;
  onClick: () => void;
}

interface ToastMessage {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: ToastActionMessage;
}

function SaleStatusBadge({ status }: { status: SaleDetail["status"] }) {
  return status === "void" ? <Badge tone="terracotta">Voided</Badge> : <Badge>Completed</Badge>;
}

function BackToSales() {
  const router = useRouter();

  return (
    <Link
      className="inline-flex w-fit items-center gap-1 rounded-sm text-small font-semibold text-ink-muted underline-offset-4 hover:text-ink hover:underline"
      href="/sales"
      onClick={(event) => {
        // Going back keeps the list's filters, sort and page intact.
        if (typeof window !== "undefined" && window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
    >
      <ChevronLeft aria-hidden="true" className="size-4" />
      Sales
    </Link>
  );
}

function DetailRow({
  label,
  value,
  strong = false,
  negative = false,
  className,
}: {
  label: string;
  value: string;
  strong?: boolean;
  negative?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", className)}>
      <span className="text-small text-ink-muted">{label}</span>
      <span
        className={cn(
          "text-right text-small whitespace-nowrap tabular-nums",
          strong ? "text-body-strong text-ink" : "text-ink",
          negative && "font-semibold text-terracotta-600",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function CustomerAndPaymentCard({ sale }: { sale: SaleDetail }) {
  const customerName = sale.customer_name?.trim() || "Walk-in customer";
  const note = sale.note?.trim() ?? "";

  return (
    <Card className="p-5">
      <h2 className="text-h2 text-ink">Customer &amp; payment</h2>

      <div className="mt-4 flex flex-col gap-4">
        <div className="flex flex-col gap-0.5">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Customer</p>
          <p className="text-body text-ink">{customerName}</p>
          {sale.customer_phone ? (
            <p className="text-small text-ink-muted tabular-nums">{sale.customer_phone}</p>
          ) : null}
        </div>

        <div className="flex flex-col gap-0.5">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Payment</p>
          <p className="text-body text-ink">{sale.payment_method_name}</p>
        </div>

        <div className="flex flex-col gap-0.5">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Recorded by</p>
          <p className="text-body text-ink">{sale.created_by_name}</p>
          <p className="text-small text-ink-muted">
            <time dateTime={sale.created_at} title={new Date(sale.created_at).toISOString()}>
              {formatDateTime(sale.created_at)}
            </time>
          </p>
        </div>

        {note.length > 0 ? (
          <div className="flex flex-col gap-0.5">
            <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Note</p>
            <p className="text-body whitespace-pre-line text-ink">{note}</p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function TotalsCard({ sale, isOwner }: { sale: SaleDetail; isOwner: boolean }) {
  const profit = sale.gross_profit_paise;

  return (
    <Card className="p-5">
      <h2 className="text-h2 text-ink">Totals</h2>

      <div className="mt-4 flex flex-col gap-2.5">
        <DetailRow label="Subtotal" value={formatPaise(sale.subtotal_paise)} />
        <DetailRow
          className="border-t border-border pt-2.5"
          strong
          label="Total"
          value={formatPaise(sale.total_paise)}
        />

        {isOwner ? (
          <>
            <DetailRow
              label="Total cost"
              value={
                typeof sale.total_cost_paise === "number" ? formatPaise(sale.total_cost_paise) : "—"
              }
            />
            <DetailRow
              label="Gross profit"
              negative={typeof profit === "number" && profit < 0}
              value={typeof profit === "number" ? formatPaise(profit) : "—"}
            />
            <DetailRow
              label="Gross margin"
              value={formatMarginPercentValue(saleMarginPercent(sale))}
            />
          </>
        ) : null}
      </div>
    </Card>
  );
}

function initialToast(params: URLSearchParams): ToastMessage | null {
  if (params.get("created") === "1") {
    return {
      id: 1,
      title: "Sale recorded",
      description: "Stock and totals have been updated.",
      tone: "success",
    };
  }

  return null;
}

export interface SaleDetailPageProps {
  saleId: string;
}

/**
 * `/sales/[saleId]` (08-screens/07 §1–6, §8–10). Owner and Staff share the
 * layout; the API redacts cost/profit for Staff and this component also gates
 * those rows on the signed-in role. The split receipt button generates the PDF
 * in the browser from this sale plus `/meta`.
 */
export function SaleDetailPage({ saleId }: SaleDetailPageProps) {
  const { api, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const urlParams = useMemo(() => new URLSearchParams(searchKey), [searchKey]);

  const isOwner = user?.role === "owner";
  const validSaleId = isSaleId(saleId);
  const saleQuery = useSaleDetail(api, saleId, { enabled: Boolean(user) && validSaleId });
  const sale = saleQuery.data;

  const [toast, setToast] = useState<ToastMessage | null>(() => initialToast(urlParams));
  const [voidOpen, setVoidOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const [dismissedAction, setDismissedAction] = useState<string | null>(null);
  const receiptButtonRef = useRef<HTMLButtonElement>(null);
  const handledReceiptAction = useRef<string | null>(null);

  const actionParam = urlParams.get("action");
  const canVoid = Boolean(isOwner && sale?.status === "completed");
  const requestedVoid =
    actionParam === "void" && actionParam !== dismissedAction && Boolean(canVoid);
  const showVoidDialog = Boolean(sale && (voidOpen || requestedVoid));

  /*
   * The sales list deep-links here with `?action=receipt`. Generating a PDF
   * during navigation would lose the user gesture on iOS, so instead focus the
   * download button and let the person choose A4/80 mm with a real click.
   */
  useEffect(() => {
    if (actionParam !== "receipt" || !sale || handledReceiptAction.current === searchKey) {
      return;
    }

    handledReceiptAction.current = searchKey;
    receiptButtonRef.current?.scrollIntoView({ block: "center" });
    receiptButtonRef.current?.focus({ preventScroll: true });
    setToast({
      id: Date.now(),
      title: "Receipt ready to download",
      description: "Choose A4 or 80 mm PDF from the receipt menu.",
      tone: "info",
    });

    const params = new URLSearchParams(searchKey);
    params.delete("action");
    const search = params.toString();
    router.replace(search ? `?${search}` : `/sales/${encodeURIComponent(saleId)}`, {
      scroll: false,
    });
  }, [actionParam, router, sale, saleId, searchKey]);

  const loading = validSaleId && saleQuery.isPending && !sale;
  const notFound = !validSaleId || (!sale && saleQuery.isError && isSaleNotFound(saleQuery.error));
  const hardError = !sale && saleQuery.isError && !notFound;

  function notify(title: string, tone: ToastTone, description?: string) {
    setToast({ id: Date.now(), title, description, tone });
  }

  function handleReceiptError(error: unknown, retry: () => void) {
    const unsupported = error instanceof ReceiptDownloadUnsupportedError;

    setToast({
      id: Date.now(),
      title: unsupported
        ? "PDF download needs a current browser"
        : "Could not create the PDF. Try again.",
      description: unsupported
        ? "Open the app in a current version of Chrome, Edge, Firefox or Safari. This sale is unchanged."
        : "This sale is intact. Retry the download when you are ready.",
      tone: "error",
      action: unsupported ? undefined : { label: "Retry", onClick: retry },
    });
  }

  function closeVoidDialog() {
    setVoidOpen(false);
    setReturnFocus(null);

    if (actionParam) {
      setDismissedAction(actionParam);
      const params = new URLSearchParams(searchKey);
      params.delete("action");
      const search = params.toString();
      router.replace(search ? `?${search}` : `/sales/${encodeURIComponent(saleId)}`, {
        scroll: false,
      });
    }
  }

  function handleVoided() {
    closeVoidDialog();
    notify(
      "Sale voided",
      "success",
      "Stock has been restored and the sale is excluded from revenue and profit.",
    );
  }

  function handleAlreadyVoid() {
    closeVoidDialog();
    notify(
      "This sale was already voided.",
      "error",
      "The sale has been refreshed to its latest state.",
    );
    void saleQuery.refetch();
  }

  return (
    <ToastProvider>
      <div className="flex min-w-0 flex-col gap-6 pb-24 md:pb-0">
        {loading ? (
          <SaleDetailLoadingState onRetry={() => void saleQuery.refetch()} />
        ) : notFound ? (
          <SaleDetailNotFoundState />
        ) : hardError ? (
          <SaleDetailErrorState error={saleQuery.error} onRetry={() => void saleQuery.refetch()} />
        ) : sale ? (
          <>
            <header className="flex min-w-0 flex-col gap-4">
              <BackToSales />

              <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
                      Sale <span className="tabular-nums">{sale.sale_code}</span>
                    </h1>
                    <SaleStatusBadge status={sale.status} />
                  </div>

                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-ink-muted">
                    <time dateTime={sale.sold_at} title={new Date(sale.sold_at).toISOString()}>
                      {formatDateTime(sale.sold_at)}
                    </time>
                    <span aria-hidden="true">·</span>
                    <span>Recorded by {sale.created_by_name}</span>
                  </p>
                </div>

                <div className="flex flex-col gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:justify-end max-md:border-t max-md:border-border max-md:bg-surface max-md:p-4 max-md:pb-[max(1rem,env(safe-area-inset-bottom))] max-md:shadow-dialog sm:flex-row lg:shrink-0">
                  <ReceiptDownloadButton
                    className="w-full sm:w-auto"
                    mainButtonRef={receiptButtonRef}
                    onError={handleReceiptError}
                    onNotify={notify}
                    sale={sale}
                  />

                  {canVoid ? (
                    <Button
                      className="h-11 md:h-10"
                      onClick={(event) => {
                        setReturnFocus(event.currentTarget);
                        setVoidOpen(true);
                      }}
                      variant="danger"
                    >
                      <Ban aria-hidden="true" className="size-4" />
                      Void sale
                    </Button>
                  ) : null}
                </div>
              </div>
            </header>

            {saleQuery.isError ? (
              <Card className="border-terracotta-600/40 p-3" role="alert">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-small text-ink">
                    This sale couldn&apos;t refresh. Showing the last version.
                  </p>
                  <Button onClick={() => void saleQuery.refetch()} size="sm" variant="secondary">
                    Retry
                  </Button>
                </div>
              </Card>
            ) : null}

            {sale.status === "void" ? <SaleVoidedBanner sale={sale} /> : null}

            <div className="grid min-w-0 gap-4 md:grid-cols-2">
              <CustomerAndPaymentCard sale={sale} />
              <TotalsCard isOwner={Boolean(isOwner)} sale={sale} />
            </div>

            <SaleItems isOwner={Boolean(isOwner)} sale={sale} />

            <p className="text-helper text-ink-muted">
              {saleUnits(sale)} {saleUnits(sale) === 1 ? "unit" : "units"} sold on this sale.
            </p>
          </>
        ) : null}
      </div>

      {sale && showVoidDialog ? (
        <VoidSaleDialog
          onAlreadyVoid={handleAlreadyVoid}
          onClose={closeVoidDialog}
          onVoided={handleVoided}
          returnFocus={returnFocus}
          sale={sale}
        />
      ) : null}

      <ToastViewport />
      {toast ? (
        <Toast
          key={toast.id}
          onOpenChange={(open) => {
            if (!open) {
              setToast(null);
            }
          }}
          open
          tone={toast.tone}
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <ToastTitle>{toast.title}</ToastTitle>
            {toast.description ? <ToastDescription>{toast.description}</ToastDescription> : null}
          </div>
          {toast.action ? (
            <ToastAction
              altText={toast.action.label}
              onClick={() => {
                const action = toast.action;
                setToast(null);
                action?.onClick();
              }}
            >
              {toast.action.label}
            </ToastAction>
          ) : null}
          <ToastClose />
        </Toast>
      ) : null}
    </ToastProvider>
  );
}
