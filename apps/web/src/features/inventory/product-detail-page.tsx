"use client";

import {
  Archive,
  ChevronLeft,
  PackagePlus,
  Pencil,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  type ToastTone,
} from "@/components/ui/toast";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/lib/cn";
import {
  formatCount,
  formatDateTime,
  formatPaise,
  formatRelativeTime,
  initialFor,
} from "@/lib/format";
import { isProductNotFound, requestIdForError } from "./errors";
import { useProduct } from "./hooks";
import { formatMarginPercent } from "./money";
import type { Product } from "./types";
import { AdjustStockDialog } from "./components/adjust-stock-dialog";
import { ArchiveProductDialog } from "./components/product-archive-dialog";
import { ProductThumbnail } from "./components/product-thumbnail";
import { RestockDialog } from "./components/restock-dialog";
import { RestoreProductDialog } from "./components/product-restore-dialog";
import { SalesHistoryPanel } from "./components/sales-history-panel";
import { StockHistoryPanel } from "./components/stock-history-panel";
import {
  ProductDetailErrorState,
  ProductDetailLoadingState,
  ProductNotFoundState,
} from "./components/product-states";
import { StockBadge } from "./components/stock-badge";
import { stockStatusInfo } from "./stock";

type HistoryTab = "stock" | "sales";
type DialogKind = "archive" | "restore" | "restock" | "adjust" | null;

interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

function tabFromValue(value: string | null): HistoryTab {
  return value === "sales" ? "sales" : "stock";
}

function BackToInventory() {
  const router = useRouter();

  return (
    <Link
      className="inline-flex w-fit items-center gap-1 rounded-sm text-small font-semibold text-ink-muted underline-offset-4 hover:text-ink hover:underline"
      href="/inventory"
      onClick={(event) => {
        // History keeps the list's filters, sort and page intact.
        if (typeof window !== "undefined" && window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
    >
      <ChevronLeft aria-hidden="true" className="size-4" />
      Inventory
    </Link>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col gap-2 p-5 shadow-neu-sm", className)}>
      <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">{label}</p>
      <p className="text-metric-sm text-ink tabular-nums">{value}</p>
      {hint ? <div className="text-small text-ink-muted">{hint}</div> : null}
    </Card>
  );
}

function ProductHeader({
  product,
  isOwner,
  onArchive,
  onRestore,
  onRestock,
  onAdjust,
}: {
  product: Product;
  isOwner: boolean;
  onArchive: (trigger: HTMLElement) => void;
  onRestore: (trigger: HTMLElement) => void;
  onRestock: (trigger: HTMLElement) => void;
  onAdjust: (trigger: HTMLElement) => void;
}) {
  const archived = !product.is_active;
  const outOfStock = product.is_active && product.stock_quantity <= 0;
  const lowStock = product.is_active && product.stock_quantity <= product.low_stock_threshold;
  const editHref = `/inventory/${encodeURIComponent(product.id)}/edit`;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <BackToInventory />

      <div className="flex min-w-0 flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {product.image_url ? (
            <ProductThumbnail
              className="size-[72px] shrink-0 rounded-[12px]"
              name={product.name}
              src={product.image_url}
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex size-[72px] shrink-0 items-center justify-center rounded-[12px] border border-border bg-surface text-h2 font-bold text-ink-muted"
            >
              {initialFor(product.name)}
            </span>
          )}

          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
                {product.name}
              </h1>
              <StockBadge product={product} />
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-muted">
              <span className="font-semibold text-ink">{product.sku}</span>
              <span aria-hidden="true">·</span>
              <span>{product.category?.name ?? "Uncategorised"}</span>
            </p>
            <p className="text-small text-ink-muted">
              Updated{" "}
              <time dateTime={product.updated_at} title={formatDateTime(product.updated_at)}>
                {formatRelativeTime(product.updated_at)}
              </time>
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 [&_a]:h-11 sm:[&_a]:h-10 [&_button]:h-11 sm:[&_button]:h-10">
          {isOwner ? (
            <>
              {archived ? (
                <>
                  <Button
                    leadingIcon={<RotateCcw aria-hidden="true" className="size-4" />}
                    onClick={(event) => {
                      onRestore(event.currentTarget);
                    }}
                  >
                    Restore
                  </Button>
                  {product.stock_quantity > 0 ? (
                    <Button
                      leadingIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
                      onClick={(event) => {
                        onAdjust(event.currentTarget);
                      }}
                      variant="secondary"
                    >
                      Adjust stock
                    </Button>
                  ) : null}
                </>
              ) : (
                <>
                  <Button
                    leadingIcon={<PackagePlus aria-hidden="true" className="size-4" />}
                    onClick={(event) => {
                      onRestock(event.currentTarget);
                    }}
                    variant={lowStock ? "primary" : "secondary"}
                  >
                    Restock
                  </Button>
                  <Button
                    leadingIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
                    onClick={(event) => {
                      onAdjust(event.currentTarget);
                    }}
                    variant="secondary"
                  >
                    Adjust stock
                  </Button>
                  <Button asChild variant={lowStock ? "secondary" : "primary"}>
                    <Link href={editHref}>
                      <Pencil aria-hidden="true" className="size-4" />
                      Edit
                    </Link>
                  </Button>
                  <Button
                    leadingIcon={<Archive aria-hidden="true" className="size-4" />}
                    onClick={(event) => {
                      onArchive(event.currentTarget);
                    }}
                    variant="danger"
                  >
                    Archive
                  </Button>
                </>
              )}
            </>
          ) : !archived || product.stock_quantity > 0 ? (
            <Button
              leadingIcon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
              onClick={(event) => {
                onAdjust(event.currentTarget);
              }}
              variant="secondary"
            >
              Adjust stock
            </Button>
          ) : null}
        </div>
      </div>

      {archived ? (
        <div
          className="rounded-md border border-slate-600/30 bg-slate-100 p-3 text-small text-slate-600"
          role="status"
        >
          <p className="font-semibold">This product is archived.</p>
          <p>
            It stays out of inventory and sale entry. Its sales history and stock movements are
            kept. {isOwner ? "Restore it to make it active again." : "Ask the owner to restore it."}
          </p>
        </div>
      ) : outOfStock ? (
        <div
          className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
          role="status"
        >
          <p className="font-semibold">Out of stock.</p>
          <p>
            {isOwner
              ? "Restock this product to make it available for sale again."
              : "Ask the owner to restock this product."}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function SummaryCards({ product, isOwner }: { product: Product; isOwner: boolean }) {
  const stock = stockStatusInfo(product);
  const stockHint =
    product.stock_quantity <= product.low_stock_threshold && product.low_stock_threshold > 0
      ? `At or below the threshold of ${formatCount(product.low_stock_threshold)}`
      : undefined;

  const margin =
    product.profit_margin_pct !== undefined && product.profit_margin_pct !== null
      ? `${product.profit_margin_pct.toFixed(1)}%`
      : product.purchase_price_paise !== undefined
        ? formatMarginPercent(product.purchase_price_paise, product.selling_price_paise)
        : "—";

  return (
    <section aria-labelledby="summary-heading" className="flex flex-col gap-3">
      <h2 className="text-h2 text-ink" id="summary-heading">
        Summary
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SummaryCard
          hint={`${stock.label}${stockHint ? ` · ${stockHint}` : ""}`}
          label="Stock"
          value={formatCount(product.stock_quantity)}
        />
        <SummaryCard
          hint="Alert when stock is at or below this number"
          label="Low-stock threshold"
          value={formatCount(product.low_stock_threshold)}
        />

        {isOwner ? (
          <>
            <SummaryCard
              hint="Used for cost snapshots on new sales"
              label="Purchase price"
              value={
                product.purchase_price_paise !== undefined
                  ? formatPaise(product.purchase_price_paise)
                  : "—"
              }
            />
            <SummaryCard label="Selling price" value={formatPaise(product.selling_price_paise)} />
            <SummaryCard
              hint="(Selling − purchase) ÷ selling"
              label="Gross margin"
              value={margin}
            />
            <SummaryCard
              label="Inventory value"
              value={
                product.inventory_value_paise !== undefined
                  ? formatPaise(product.inventory_value_paise)
                  : "—"
              }
            />
          </>
        ) : (
          <SummaryCard label="Selling price" value={formatPaise(product.selling_price_paise)} />
        )}
      </div>
    </section>
  );
}

function DescriptionSection({ description }: { description: string | null }) {
  const trimmed = description?.trim() ?? "";

  return (
    <Card className="p-5">
      <h2 className="text-h2 text-ink">Description</h2>
      {trimmed.length > 0 ? (
        <p className="mt-3 max-w-[72ch] text-body whitespace-pre-line text-ink">{trimmed}</p>
      ) : (
        <p className="mt-3 text-body text-ink-muted">No description.</p>
      )}
    </Card>
  );
}

function HistoryTabs({
  tab,
  onTabChange,
  product,
  isOwner,
}: {
  tab: HistoryTab;
  onTabChange: (tab: HistoryTab) => void;
  product: Product;
  isOwner: boolean;
}) {
  return (
    <Card className="p-5">
      <Tabs onValueChange={(value) => onTabChange(tabFromValue(value))} value={tab}>
        <TabsList aria-label="Product history">
          <TabsTrigger value="stock">Stock history</TabsTrigger>
          <TabsTrigger value="sales">Sales history</TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <StockHistoryPanel isOwner={isOwner} product={product} />
        </TabsContent>

        <TabsContent value="sales">
          <SalesHistoryPanel isOwner={isOwner} product={product} />
        </TabsContent>
      </Tabs>
    </Card>
  );
}

export interface ProductDetailPageProps {
  productId: string;
}

function initialToast(params: URLSearchParams): ToastMessage | null {
  if (params.get("image_failed") === "1") {
    return {
      id: 1,
      message: "Product saved, but the image upload failed. Add it from Edit.",
      tone: "error",
    };
  }

  if (params.get("created") === "1") {
    return { id: 1, message: "Product created", tone: "success" };
  }

  if (params.get("updated") === "1") {
    return { id: 1, message: "Product updated", tone: "success" };
  }

  return null;
}

/**
 * `/inventory/[productId]` (08-screens/04-product-detail-and-forms.md §1).
 * Owner and Staff share the screen; cost data is omitted for Staff by both the
 * API serialisation and this component.
 */
export function ProductDetailPage({ productId }: ProductDetailPageProps) {
  const { api, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const urlParams = useMemo(() => new URLSearchParams(searchKey), [searchKey]);

  const isOwner = user?.role === "owner";
  const productQuery = useProduct(api, productId, { enabled: Boolean(user) });
  const product = productQuery.data;

  const [tab, setTab] = useState<HistoryTab>(() => tabFromValue(urlParams.get("tab")));
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [dismissedAction, setDismissedAction] = useState<string | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(() => initialToast(urlParams));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- deliberate back/forward URL synchronisation
    setTab(tabFromValue(urlParams.get("tab")));
  }, [urlParams]);

  const actionParam = urlParams.get("action");
  const canRestock = isOwner && Boolean(product?.is_active);
  const canAdjust = Boolean(product && (product.is_active || product.stock_quantity > 0));

  let requestedDialog: DialogKind = null;

  if (actionParam && actionParam !== dismissedAction) {
    switch (actionParam) {
      case "archive":
      case "restore":
        requestedDialog = isOwner ? actionParam : null;
        break;
      case "restock":
        requestedDialog = canRestock ? "restock" : null;
        break;
      case "adjust":
        requestedDialog = canAdjust ? "adjust" : null;
        break;
      default:
        requestedDialog = null;
    }
  }

  const activeDialog = dialog ?? requestedDialog;

  function notify(message: string, tone: ToastTone = "success") {
    setToast({ id: Date.now(), message, tone });
  }

  function replaceParams(mutate: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchKey);
    mutate(params);
    const search = params.toString();
    router.replace(search ? `?${search}` : `/inventory/${encodeURIComponent(productId)}`, {
      scroll: false,
    });
  }

  function handleTabChange(next: HistoryTab) {
    setTab(next);
    replaceParams((params) => params.set("tab", next));
  }

  function closeDialog() {
    setDialog(null);
    setReturnFocus(null);

    if (actionParam) {
      setDismissedAction(actionParam);
      replaceParams((params) => params.delete("action"));
    }
  }

  function reloadLatest() {
    closeDialog();
    void productQuery.refetch();
  }

  const loading = productQuery.isPending && !product;
  const notFound = productQuery.isError && isProductNotFound(productQuery.error);
  const hardError = productQuery.isError && !product && !notFound;

  return (
    <ToastProvider>
      <div className="flex min-w-0 flex-col gap-6">
        {loading ? (
          <ProductDetailLoadingState onRetry={() => void productQuery.refetch()} />
        ) : notFound ? (
          <ProductNotFoundState />
        ) : hardError ? (
          <ProductDetailErrorState
            error={productQuery.error}
            onRetry={() => void productQuery.refetch()}
          />
        ) : product ? (
          <>
            <ProductHeader
              isOwner={isOwner}
              onAdjust={(trigger) => {
                setReturnFocus(trigger);
                setDialog("adjust");
              }}
              onArchive={(trigger) => {
                setReturnFocus(trigger);
                setDialog("archive");
              }}
              onRestock={(trigger) => {
                setReturnFocus(trigger);
                setDialog("restock");
              }}
              onRestore={(trigger) => {
                setReturnFocus(trigger);
                setDialog("restore");
              }}
              product={product}
            />
            {productQuery.isError ? (
              <Card className="border-terracotta-600/40 p-3" role="alert">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-small text-ink">
                    This product couldn&apos;t refresh. Showing the last version.
                    {requestIdForError(productQuery.error) ? (
                      <span className="block text-helper text-ink-muted">
                        Request ID: {requestIdForError(productQuery.error)}
                      </span>
                    ) : null}
                  </p>
                  <Button onClick={() => void productQuery.refetch()} size="sm" variant="secondary">
                    Retry
                  </Button>
                </div>
              </Card>
            ) : null}

            <SummaryCards isOwner={isOwner} product={product} />
            <DescriptionSection description={product.description} />
            <HistoryTabs
              isOwner={isOwner}
              onTabChange={handleTabChange}
              product={product}
              tab={tab}
            />
          </>
        ) : null}
      </div>

      {product && activeDialog === "archive" ? (
        <ArchiveProductDialog
          onAdjustStock={() => setDialog("adjust")}
          onArchived={(message) => {
            closeDialog();
            notify(message);
          }}
          onClose={closeDialog}
          onReload={reloadLatest}
          product={product}
          returnFocus={returnFocus}
        />
      ) : null}

      {product && activeDialog === "restore" ? (
        <RestoreProductDialog
          onClose={closeDialog}
          onReload={reloadLatest}
          onRestored={(message) => {
            closeDialog();
            notify(message);
          }}
          product={product}
          returnFocus={returnFocus}
        />
      ) : null}

      {product && activeDialog === "restock" ? (
        <RestockDialog
          onClose={closeDialog}
          onRestocked={(message) => {
            closeDialog();
            notify(message);
          }}
          product={product}
          returnFocus={returnFocus}
        />
      ) : null}

      {product && activeDialog === "adjust" ? (
        <AdjustStockDialog
          onAdjusted={(message) => {
            closeDialog();
            notify(message);
          }}
          onClose={closeDialog}
          product={product}
          returnFocus={returnFocus}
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
            <ToastTitle>{toast.message}</ToastTitle>
            {toast.tone === "success" ? (
              <ToastDescription>Inventory and product history stay in sync.</ToastDescription>
            ) : null}
          </div>
          <ToastClose />
        </Toast>
      ) : null}
    </ToastProvider>
  );
}
