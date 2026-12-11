"use client";

import { ChevronLeft, WandSparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { formatPaise } from "@/lib/format";
import { fetchSkuSuggestion, getProduct } from "./api";
import {
  DUPLICATE_SKU_MESSAGE,
  PRODUCT_MODIFIED_MESSAGE,
  fieldErrorsFromError,
  isApiErrorCode,
  isProductNotFound,
  messageForError,
  requestIdForError,
} from "./errors";
import {
  useCreateProduct,
  useInventoryCategories,
  useProduct,
  useRemoveProductImage,
  useUpdateProduct,
  useUploadProductImage,
} from "./hooks";
import {
  belowCostWarning,
  formatMarginPercent,
  formatPaiseInput,
  parseRupeesToPaise,
} from "./money";
import { normaliseSku, sanitiseSkuInput, validateSku } from "./sku";
import type { Product, ProductCreateInput, ProductUpdateInput } from "./types";
import {
  ProductFormLoadErrorState,
  ProductFormLoadingState,
  ProductNotFoundState,
} from "./components/product-states";
import { ProductImageField } from "./components/product-image-field";
import { TextareaField } from "./components/textarea-field";

const NAME_MAX = 120;
const DESCRIPTION_MAX = 1_000;
const NOTE_MAX = 300;
const MAX_STOCK = 100_000;
const DEFAULT_THRESHOLD = 5;

export type ProductFormMode = "create" | "edit";

interface FormValues {
  name: string;
  sku: string;
  description: string;
  categoryId: string;
  purchasePrice: string;
  sellingPrice: string;
  lowStockThreshold: string;
  openingStock: string;
  openingNote: string;
}

type FieldKey = keyof FormValues;
type FieldErrors = Partial<Record<FieldKey, string>>;

const FIELD_IDS: Record<FieldKey, string> = {
  name: "product-name",
  sku: "product-sku",
  description: "product-description",
  categoryId: "product-category",
  purchasePrice: "product-purchase-price",
  sellingPrice: "product-selling-price",
  lowStockThreshold: "product-threshold",
  openingStock: "product-opening-stock",
  openingNote: "product-opening-note",
};

const FIELD_ORDER: FieldKey[] = [
  "name",
  "sku",
  "categoryId",
  "purchasePrice",
  "sellingPrice",
  "lowStockThreshold",
  "openingStock",
  "description",
  "openingNote",
];

const SERVER_FIELD_KEYS: Record<string, FieldKey> = {
  name: "name",
  sku: "sku",
  description: "description",
  category_id: "categoryId",
  purchase_price: "purchasePrice",
  selling_price: "sellingPrice",
  low_stock_threshold: "lowStockThreshold",
  opening_stock: "openingStock",
  opening_note: "openingNote",
};

const EMPTY_VALUES: FormValues = {
  name: "",
  sku: "",
  description: "",
  categoryId: "",
  purchasePrice: "",
  sellingPrice: "",
  lowStockThreshold: String(DEFAULT_THRESHOLD),
  openingStock: "0",
  openingNote: "",
};

function valuesFromProduct(product: Product): FormValues {
  return {
    name: product.name,
    sku: product.sku,
    description: product.description ?? "",
    categoryId: product.category?.id ?? "",
    purchasePrice:
      product.purchase_price_paise !== undefined
        ? formatPaiseInput(product.purchase_price_paise)
        : "",
    sellingPrice: formatPaiseInput(product.selling_price_paise),
    lowStockThreshold: String(product.low_stock_threshold),
    openingStock: "0",
    openingNote: "",
  };
}

function parseWholeNumber(value: string, min: number, max: number): number | null {
  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function focusField(key: FieldKey) {
  const element = document.getElementById(FIELD_IDS[key]);

  if (element instanceof HTMLElement) {
    element.focus();
  }
}

function BackLink({
  href,
  label,
  onNavigate,
}: {
  href: string;
  label: string;
  onNavigate: (href: string) => void;
}) {
  return (
    <Link
      className="inline-flex w-fit items-center gap-1 rounded-sm text-small font-semibold text-ink-muted underline-offset-4 hover:text-ink hover:underline"
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onNavigate(href);
      }}
    >
      <ChevronLeft aria-hidden="true" className="size-4" />
      {label}
    </Link>
  );
}

export interface ProductFormPageProps {
  mode: ProductFormMode;
  /** Required for edit. */
  productId?: string;
}

/**
 * `/inventory/new` and `/inventory/[productId]/edit`
 * (08-screens/04-product-detail-and-forms.md §2). The route is Owner-only; the
 * form is a page-level sheet on desktop and a full-screen page on mobile.
 */
export function ProductFormPage({ mode, productId = "" }: ProductFormPageProps) {
  const { api, user } = useAuth();
  const router = useRouter();
  const isEdit = mode === "edit";
  const backHref = isEdit ? `/inventory/${encodeURIComponent(productId)}` : "/inventory";

  const productQuery = useProduct(api, productId, {
    enabled: isEdit && Boolean(user),
  });
  const categoriesQuery = useInventoryCategories(api, true, { enabled: Boolean(user) });
  const createMutation = useCreateProduct(api);
  const updateMutation = useUpdateProduct(api);
  const uploadMutation = useUploadProductImage(api);
  const removeMutation = useRemoveProductImage(api);

  const [values, setValues] = useState<FormValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formRequestId, setFormRequestId] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [generatingSku, setGeneratingSku] = useState(false);
  const [skuError, setSkuError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(!isEdit);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [overwriting, setOverwriting] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<FormValues>(EMPTY_VALUES);
  const bypassGuardRef = useRef(false);

  const product = productQuery.data;
  const pending =
    createMutation.isPending ||
    updateMutation.isPending ||
    overwriting ||
    uploadMutation.isPending ||
    removeMutation.isPending;

  useEffect(() => {
    if (!isEdit || !product || hydrated) {
      return;
    }

    const next = valuesFromProduct(product);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate the form once the edit payload arrives
    setValues(next);
    setBaseline(next);
    setHydrated(true);
  }, [hydrated, isEdit, product]);

  const dirty = useMemo(() => {
    const valuesChanged = JSON.stringify(values) !== JSON.stringify(baseline);
    return valuesChanged || (mode === "create" && Boolean(imageFile));
  }, [baseline, imageFile, mode, values]);

  useEffect(() => {
    if (!dirty) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    function handleLinkClick(event: MouseEvent) {
      if (bypassGuardRef.current || !(event.target instanceof Element)) {
        return;
      }

      const anchor = event.target.closest("a[href]");

      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }

      const href = anchor.getAttribute("href");

      if (!href || href.startsWith("#") || anchor.target === "_blank") {
        return;
      }

      const url = new URL(href, window.location.href);

      if (url.origin !== window.location.origin) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setPendingHref(`${url.pathname}${url.search}`);
    }

    function handlePopState() {
      window.history.pushState(null, "", window.location.href);
      setPendingHref(backHref);
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleLinkClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleLinkClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [backHref, dirty]);

  const categoryOptions = useMemo(() => {
    const options = (categoriesQuery.data ?? [])
      .filter((category) => category.is_active || category.id === values.categoryId)
      .map((category) => ({
        value: category.id,
        label: category.is_active ? category.name : `${category.name} (inactive)`,
      }));

    if (values.categoryId && !options.some((option) => option.value === values.categoryId)) {
      options.push({
        value: values.categoryId,
        label: product?.category?.name ?? "Selected category",
      });
    }

    return options;
  }, [categoriesQuery.data, product?.category?.name, values.categoryId]);

  const purchase = parseRupeesToPaise(values.purchasePrice);
  const selling = parseRupeesToPaise(values.sellingPrice);
  const marginText =
    purchase.paise !== null && selling.paise !== null
      ? formatMarginPercent(purchase.paise, selling.paise)
      : "—";
  const belowCost =
    purchase.paise !== null && selling.paise !== null
      ? belowCostWarning(purchase.paise, selling.paise)
      : null;

  function setField(key: FieldKey, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!(key in current)) {
        return current;
      }

      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
    setFormRequestId(null);
  }

  function requestLeave(href: string) {
    if (bypassGuardRef.current || !dirty) {
      router.push(href);
      return;
    }

    setPendingHref(href);
  }

  function discardAndLeave() {
    const href = pendingHref;
    bypassGuardRef.current = true;
    setPendingHref(null);
    if (href) {
      router.push(href);
    }
  }

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    const name = values.name.trim();

    if (name.length < 2) {
      next.name = "Enter a name between 2 and 120 characters.";
    } else if (name.length > NAME_MAX) {
      next.name = "Keep the name to 120 characters or fewer.";
    }

    const skuMessage = validateSku(values.sku);

    if (skuMessage) {
      next.sku = skuMessage;
    }

    if (!values.categoryId) {
      next.categoryId = "Choose a category.";
    }

    if (!values.purchasePrice.trim()) {
      next.purchasePrice = "Enter a purchase price.";
    } else if (purchase.error) {
      next.purchasePrice = purchase.error;
    } else if (purchase.paise === null) {
      next.purchasePrice = "Enter a purchase price.";
    }

    if (!values.sellingPrice.trim()) {
      next.sellingPrice = "Enter a selling price.";
    } else if (selling.error) {
      next.sellingPrice = selling.error;
    } else if (selling.paise === null) {
      next.sellingPrice = "Enter a selling price.";
    }

    if (parseWholeNumber(values.lowStockThreshold, 0, MAX_STOCK) === null) {
      next.lowStockThreshold = "Enter a whole number from 0 to 100,000.";
    }

    if (!isEdit && parseWholeNumber(values.openingStock, 0, MAX_STOCK) === null) {
      next.openingStock = "Enter a whole number from 0 to 100,000.";
    }

    if (values.description.trim().length > DESCRIPTION_MAX) {
      next.description = "Keep the description to 1,000 characters or fewer.";
    }

    if (!isEdit && values.openingNote.trim().length > NOTE_MAX) {
      next.openingNote = "Keep the note to 300 characters or fewer.";
    }

    return next;
  }

  function applyErrors(next: FieldErrors) {
    setErrors(next);

    const first = FIELD_ORDER.find((key) => next[key]);
    if (first) {
      focusField(first);
    }
  }

  async function handleGenerateSku() {
    setGeneratingSku(true);
    setSkuError(null);

    try {
      const suggestion = await fetchSkuSuggestion(api);
      setField("sku", suggestion.sku);
    } catch (error) {
      setSkuError(messageForError(error));
    } finally {
      setGeneratingSku(false);
    }
  }

  function buildCreateInput(): ProductCreateInput {
    return {
      name: values.name.trim(),
      sku: normaliseSku(values.sku),
      description: values.description.trim() || null,
      category_id: values.categoryId,
      purchase_price_paise: parseRupeesToPaise(values.purchasePrice).paise ?? 0,
      selling_price_paise: parseRupeesToPaise(values.sellingPrice).paise ?? 0,
      low_stock_threshold: parseWholeNumber(values.lowStockThreshold, 0, MAX_STOCK) ?? 0,
      opening_stock: parseWholeNumber(values.openingStock, 0, MAX_STOCK) ?? 0,
      opening_note: values.openingNote.trim() || null,
    };
  }

  function buildUpdateInput(expectedUpdatedAt: string): ProductUpdateInput {
    return {
      name: values.name.trim(),
      sku: normaliseSku(values.sku),
      description: values.description.trim() || null,
      category_id: values.categoryId,
      purchase_price_paise: parseRupeesToPaise(values.purchasePrice).paise ?? 0,
      selling_price_paise: parseRupeesToPaise(values.sellingPrice).paise ?? 0,
      low_stock_threshold: parseWholeNumber(values.lowStockThreshold, 0, MAX_STOCK) ?? 0,
      expected_updated_at: expectedUpdatedAt,
    };
  }

  function applyServerErrors(error: unknown) {
    const serverErrors = fieldErrorsFromError(error);
    const mapped: FieldErrors = {};

    for (const [apiField, message] of Object.entries(serverErrors)) {
      const key = SERVER_FIELD_KEYS[apiField];

      if (key) {
        mapped[key] = message;
      }
    }

    if (Object.keys(mapped).length > 0) {
      applyErrors({ ...errors, ...mapped });
      return true;
    }

    return false;
  }

  async function finishCreate() {
    try {
      const created = await createMutation.mutateAsync(buildCreateInput());
      let imageFailed = false;

      if (imageFile) {
        try {
          await uploadMutation.mutateAsync({ id: created.id, file: imageFile });
        } catch {
          imageFailed = true;
        }
      }

      bypassGuardRef.current = true;
      const params = new URLSearchParams({ created: "1" });
      if (imageFailed) {
        params.set("image_failed", "1");
      }
      router.push(`/inventory/${encodeURIComponent(created.id)}?${params.toString()}`);
    } catch (error) {
      handleSubmitError(error);
    }
  }

  async function finishUpdate() {
    if (!product) {
      return;
    }

    try {
      await updateMutation.mutateAsync({
        id: product.id,
        input: buildUpdateInput(product.updated_at),
      });
      bypassGuardRef.current = true;
      router.push(`/inventory/${encodeURIComponent(product.id)}?updated=1`);
    } catch (error) {
      handleSubmitError(error);
    }
  }

  function handleSubmitError(error: unknown) {
    if (isApiErrorCode(error, "DUPLICATE_SKU")) {
      setErrors((current) => ({ ...current, sku: DUPLICATE_SKU_MESSAGE }));
      window.setTimeout(() => focusField("sku"), 0);
      return;
    }

    if (isApiErrorCode(error, "PRODUCT_MODIFIED")) {
      setConflictOpen(true);
      setConflictError(PRODUCT_MODIFIED_MESSAGE);
      return;
    }

    if (error instanceof ApiError && error.status === 403) {
      router.replace("/unauthorized");
      return;
    }

    if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
      if (applyServerErrors(error)) {
        return;
      }
    }

    setFormError(messageForError(error));
    setFormRequestId(requestIdForError(error));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending) {
      return;
    }

    setFormError(null);
    setFormRequestId(null);
    setSkuError(null);

    const nextErrors = validate();

    if (Object.keys(nextErrors).length > 0) {
      applyErrors(nextErrors);
      return;
    }

    setErrors({});

    if (isEdit) {
      await finishUpdate();
    } else {
      await finishCreate();
    }
  }

  async function reloadLatest() {
    setConflictOpen(false);
    setConflictError(null);
    setErrors({});
    setFormError(null);
    setFormRequestId(null);
    const result = await productQuery.refetch();
    const latest = result.data;

    if (latest) {
      const next = valuesFromProduct(latest);
      setValues(next);
      setBaseline(next);
    }
  }

  async function overwriteLatest() {
    if (!product) {
      return;
    }

    setOverwriting(true);
    setConflictError(null);

    try {
      const latest = await getProduct(api, product.id);
      await updateMutation.mutateAsync({
        id: product.id,
        input: buildUpdateInput(latest.updated_at),
      });
      bypassGuardRef.current = true;
      router.push(`/inventory/${encodeURIComponent(product.id)}?updated=1`);
    } catch (error) {
      if (isApiErrorCode(error, "PRODUCT_MODIFIED")) {
        setConflictError(PRODUCT_MODIFIED_MESSAGE);
      } else {
        setConflictError(messageForError(error));
      }
    } finally {
      setOverwriting(false);
    }
  }

  async function handleImageFileChange(file: File | null) {
    setImageError(null);
    setImageNotice(null);
    setImageFile(file);

    if (!file || !isEdit || !product) {
      return;
    }

    try {
      await uploadMutation.mutateAsync({ id: product.id, file });
      setImageFile(null);
      setImageNotice("Image updated.");
    } catch (error) {
      setImageError(messageForError(error));
    }
  }

  async function handleRemoveImage() {
    setImageError(null);
    setImageNotice(null);

    if (!isEdit || !product) {
      setImageFile(null);
      return;
    }

    try {
      await removeMutation.mutateAsync(product.id);
      setImageNotice("Image removed.");
    } catch (error) {
      setImageError(messageForError(error));
    }
  }

  async function retryImageUpload() {
    if (!imageFile || !product) {
      return;
    }

    setImageError(null);

    try {
      await uploadMutation.mutateAsync({ id: product.id, file: imageFile });
      setImageFile(null);
      setImageNotice("Image updated.");
    } catch (error) {
      setImageError(messageForError(error));
    }
  }

  const loading = isEdit && productQuery.isPending && !product;
  const notFound = isEdit && productQuery.isError && isProductNotFound(productQuery.error);
  const loadError = isEdit && productQuery.isError && !product && !notFound;

  if (loading) {
    return <ProductFormLoadingState />;
  }

  if (notFound) {
    return <ProductNotFoundState />;
  }

  if (loadError) {
    return (
      <ProductFormLoadErrorState
        error={productQuery.error}
        onRetry={() => void productQuery.refetch()}
      />
    );
  }

  return (
    <>
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:justify-end">
        <Card className="flex min-w-0 flex-col overflow-hidden lg:min-h-[calc(100dvh-8rem)] lg:w-[var(--sheet-width)]">
          <div className="flex flex-col gap-3 border-b border-border p-5">
            <BackLink
              href={backHref}
              label={isEdit ? "Back to product" : "Inventory"}
              onNavigate={requestLeave}
            />
            <div className="flex flex-col gap-1">
              <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
                {isEdit ? `Edit ${product?.name ?? "product"}` : "Add product"}
              </h1>
              <p className="text-body text-ink-muted">
                {isEdit
                  ? "Changes affect future sales only. Historical sale lines keep their snapshots."
                  : "Name, SKU and category are required. Opening stock is recorded as a stock-in movement."}
              </p>
              {isEdit && product ? (
                <p className="text-small text-ink-muted">
                  Status:{" "}
                  <span className="font-semibold text-ink">
                    {product.is_active ? "Active" : "Archived"}
                  </span>
                </p>
              ) : null}
            </div>
          </div>

          <form
            className="flex flex-1 flex-col"
            id="product-form"
            noValidate
            onSubmit={handleSubmit}
          >
            <div className="flex flex-1 flex-col gap-5 p-5">
              {Object.keys(errors).length > 0 ? (
                <div
                  className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
                  role="alert"
                >
                  Check the highlighted fields and try again.
                </div>
              ) : null}

              {formError ? (
                <div
                  className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
                  role="alert"
                >
                  <p>{formError}</p>
                  {formRequestId ? (
                    <p className="mt-1 text-helper">Request ID: {formRequestId}</p>
                  ) : null}
                  <Button
                    className="mt-2"
                    onClick={() => {
                      const form = document.getElementById(
                        "product-form",
                      ) as HTMLFormElement | null;
                      form?.requestSubmit();
                    }}
                    size="sm"
                    variant="secondary"
                  >
                    Retry
                  </Button>
                </div>
              ) : null}

              <div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Input
                      autoFocus={!isEdit}
                      disabled={pending}
                      error={errors.name}
                      hint="2–120 characters. Shown in inventory and sale entry."
                      id={FIELD_IDS.name}
                      label="Name"
                      maxLength={NAME_MAX}
                      onChange={(event) => setField("name", event.target.value)}
                      required
                      value={values.name}
                    />
                  </div>

                  <div className="flex items-end gap-2 sm:col-span-2">
                    <Input
                      disabled={pending}
                      error={errors.sku ?? skuError ?? undefined}
                      hint="Letters, numbers, dots, dashes or underscores. Unique case-insensitively."
                      id={FIELD_IDS.sku}
                      label="SKU"
                      maxLength={40}
                      onChange={(event) => {
                        setField("sku", sanitiseSkuInput(event.target.value));
                        setSkuError(null);
                      }}
                      required
                      value={values.sku}
                    />
                    <Button
                      aria-label="Generate SKU"
                      className="mb-6"
                      disabled={pending || generatingSku}
                      leadingIcon={<WandSparkles aria-hidden="true" className="size-4" />}
                      loading={generatingSku}
                      onClick={() => void handleGenerateSku()}
                      variant="secondary"
                    >
                      Generate
                    </Button>
                  </div>

                  <div className="sm:col-span-2">
                    <ProductImageField
                      disabled={pending}
                      error={imageError ?? undefined}
                      file={imageFile}
                      imageUrl={product?.image_url ?? null}
                      onFileChange={(file) => void handleImageFileChange(file)}
                      onRemoveImage={() => void handleRemoveImage()}
                      removing={removeMutation.isPending}
                      uploading={uploadMutation.isPending}
                    />
                    {imageNotice ? (
                      <p
                        aria-live="polite"
                        className="mt-1 text-helper text-sage-700"
                        role="status"
                      >
                        {imageNotice}
                      </p>
                    ) : null}
                    {imageError && imageFile ? (
                      <Button
                        className="mt-2"
                        onClick={() => void retryImageUpload()}
                        size="sm"
                        variant="secondary"
                      >
                        Retry image upload
                      </Button>
                    ) : null}
                  </div>

                  <Select
                    disabled={pending || categoriesQuery.isPending}
                    error={errors.categoryId}
                    hint={
                      categoriesQuery.isError
                        ? "Categories couldn't load. Retry before saving."
                        : "Each product belongs to exactly one category."
                    }
                    id={FIELD_IDS.categoryId}
                    items={categoryOptions}
                    label="Category"
                    onValueChange={(value) => setField("categoryId", value)}
                    placeholder={
                      categoriesQuery.isPending ? "Loading categories…" : "Choose a category"
                    }
                    required
                    value={values.categoryId}
                  />

                  <div className="flex items-end">
                    <Input
                      disabled
                      hint="Status changes through Archive and Restore."
                      label="Status"
                      readOnly
                      value={product ? (product.is_active ? "Active" : "Archived") : "Active"}
                    />
                  </div>

                  {!isEdit ? (
                    <Input
                      aria-describedby="product-margin-hint"
                      disabled={pending}
                      error={errors.purchasePrice}
                      hint="Stored in paise. Used for cost snapshots on new sales."
                      id={FIELD_IDS.purchasePrice}
                      inputMode="decimal"
                      label="Purchase price (₹)"
                      onBlur={() => {
                        const parsed = parseRupeesToPaise(values.purchasePrice);
                        if (parsed.paise !== null) {
                          setField("purchasePrice", formatPaiseInput(parsed.paise));
                        }
                      }}
                      onChange={(event) => setField("purchasePrice", event.target.value)}
                      prefix="₹"
                      required
                      value={values.purchasePrice}
                    />
                  ) : (
                    <Input
                      aria-describedby="product-margin-hint"
                      disabled={pending}
                      error={errors.purchasePrice}
                      hint="Changing this affects future sales only."
                      id={FIELD_IDS.purchasePrice}
                      inputMode="decimal"
                      label="Purchase price (₹)"
                      onBlur={() => {
                        const parsed = parseRupeesToPaise(values.purchasePrice);
                        if (parsed.paise !== null) {
                          setField("purchasePrice", formatPaiseInput(parsed.paise));
                        }
                      }}
                      onChange={(event) => setField("purchasePrice", event.target.value)}
                      prefix="₹"
                      required
                      value={values.purchasePrice}
                    />
                  )}

                  <Input
                    aria-describedby="product-margin-hint"
                    disabled={pending}
                    error={errors.sellingPrice}
                    id={FIELD_IDS.sellingPrice}
                    inputMode="decimal"
                    label="Selling price (₹)"
                    onBlur={() => {
                      const parsed = parseRupeesToPaise(values.sellingPrice);
                      if (parsed.paise !== null) {
                        setField("sellingPrice", formatPaiseInput(parsed.paise));
                      }
                    }}
                    onChange={(event) => setField("sellingPrice", event.target.value)}
                    prefix="₹"
                    required
                    value={values.sellingPrice}
                  />

                  <p
                    className="text-helper text-ink-muted sm:col-span-2"
                    id="product-margin-hint"
                    aria-live="polite"
                  >
                    Margin: {marginText}
                    {purchase.paise !== null && selling.paise !== null && selling.paise > 0 ? (
                      <span className="ml-2">
                        ({formatPaise(purchase.paise)} cost · {formatPaise(selling.paise)} selling)
                      </span>
                    ) : null}
                  </p>

                  {belowCost ? (
                    <p
                      className="rounded-md border border-ochre-100 bg-ochre-100 p-3 text-small text-ochre-700 sm:col-span-2"
                      role="status"
                    >
                      {belowCost}
                    </p>
                  ) : null}

                  <Input
                    disabled={pending}
                    error={errors.lowStockThreshold}
                    hint="Alert when stock is at or below this number."
                    id={FIELD_IDS.lowStockThreshold}
                    inputMode="numeric"
                    label="Low-stock threshold"
                    onChange={(event) => setField("lowStockThreshold", event.target.value)}
                    required
                    value={values.lowStockThreshold}
                  />

                  {!isEdit ? (
                    <Input
                      disabled={pending}
                      error={errors.openingStock}
                      hint="Creates a stock-in movement at the purchase price."
                      id={FIELD_IDS.openingStock}
                      inputMode="numeric"
                      label="Opening stock"
                      onChange={(event) => setField("openingStock", event.target.value)}
                      value={values.openingStock}
                    />
                  ) : (
                    <div />
                  )}

                  <div className="sm:col-span-2">
                    <TextareaField
                      disabled={pending}
                      error={errors.description}
                      hint="Optional, plain text. Line breaks are preserved on the detail page."
                      id={FIELD_IDS.description}
                      label="Description"
                      maxLength={DESCRIPTION_MAX}
                      onChange={(value) => setField("description", value)}
                      value={values.description}
                    />
                  </div>

                  {!isEdit ? (
                    <div className="sm:col-span-2">
                      <TextareaField
                        disabled={pending}
                        error={errors.openingNote}
                        hint="Optional. For example “Opening count”."
                        id={FIELD_IDS.openingNote}
                        label="Opening note"
                        maxLength={NOTE_MAX}
                        onChange={(value) => setField("openingNote", value)}
                        rows={2}
                        value={values.openingNote}
                      />
                    </div>
                  ) : null}

                  {!isEdit ? (
                    <p className="rounded-md border border-border bg-bg-subtle p-3 text-small text-ink-muted sm:col-span-2">
                      Opening stock is recorded as a stock-in movement at the purchase price.
                    </p>
                  ) : null}

                  {categoriesQuery.isError ? (
                    <div className="sm:col-span-2" role="alert">
                      <p className="text-small text-terracotta-600">
                        Categories couldn&apos;t load. Retry before saving.
                      </p>
                      <Button
                        className="mt-2"
                        onClick={() => void categoriesQuery.refetch()}
                        size="sm"
                        variant="secondary"
                      >
                        Retry categories
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-border bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              <Button
                className="h-11 sm:h-10"
                disabled={pending}
                onClick={() => requestLeave(backHref)}
                type="button"
                variant="secondary"
              >
                Cancel
              </Button>
              <Button
                aria-busy={pending || undefined}
                className="h-11 sm:h-10 sm:min-w-[9.5rem]"
                disabled={pending}
                loading={pending}
                type="submit"
              >
                {isEdit ? "Save changes" : "Create product"}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {conflictOpen ? (
        <Dialog
          onOpenChange={(open) => (!open && !overwriting ? setConflictOpen(false) : null)}
          open
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>This product changed while you were editing</DialogTitle>
              <DialogDescription>{PRODUCT_MODIFIED_MESSAGE}</DialogDescription>
            </DialogHeader>

            {conflictError && conflictError !== PRODUCT_MODIFIED_MESSAGE ? (
              <p className="mt-3 text-small text-terracotta-600" role="alert">
                {conflictError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                autoFocus
                disabled={overwriting}
                onClick={() => void reloadLatest()}
                variant="secondary"
              >
                Reload latest
              </Button>
              <Button loading={overwriting} onClick={() => void overwriteLatest()} variant="danger">
                Overwrite
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {pendingHref ? (
        <Dialog onOpenChange={(open) => (!open ? setPendingHref(null) : null)} open>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Discard changes?</DialogTitle>
              <DialogDescription>Your edits will be lost.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button autoFocus onClick={() => setPendingHref(null)} variant="secondary">
                Keep editing
              </Button>
              <Button onClick={discardAndLeave} variant="danger">
                Discard changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
