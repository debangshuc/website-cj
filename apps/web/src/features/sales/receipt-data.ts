/**
 * Receipt data mapping (08-screens/07-sale-detail-and-receipt.md §7,
 * 09-business-rules.md §5.8). Deliberately explicit: cost, profit, margin and
 * the internal sale note are never copied into the receipt object, even if the
 * Owner payload contains them.
 */

import { formatDateTime, formatPaise } from "@/lib/format";
import type { SaleDetail } from "./types";

export const RECEIPT_FORMATS = ["A4", "80mm"] as const;
export type ReceiptFormat = (typeof RECEIPT_FORMATS)[number];

export const DEFAULT_RECEIPT_FORMAT: ReceiptFormat = "A4";
export const RECEIPT_FORMAT_STORAGE_KEY = "retro-chibi.receipt-format";
export const DEFAULT_RECEIPT_FOOTER = "Thank you for shopping with Retro Chibi.";
export const DEFAULT_RECEIPT_LOGO_PATH = "/brand/logo.jpeg";

export interface ReceiptBusiness {
  business_name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  logo_url: string | null;
}

/** `GET /meta` display fields the receipt needs (06-api-contract.md §6). */
export interface ReceiptMeta {
  business: ReceiptBusiness;
  receipt: {
    receipt_footer: string | null;
  };
  timezone?: string;
  currency?: string;
}

export interface ReceiptLine {
  name: string;
  sku: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  quantityLabel: string;
  unitPriceLabel: string;
  lineTotalLabel: string;
}

export interface ReceiptData {
  format: ReceiptFormat;
  filename: string;
  businessName: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  logoUrl: string | null;
  saleCode: string;
  soldAtLabel: string;
  customerName: string | null;
  customerPhone: string | null;
  paymentMethodName: string;
  items: ReceiptLine[];
  totalPaise: number;
  totalLabel: string;
  footer: string;
  isVoid: boolean;
  voidedAtLabel: string | null;
  documentTitle: string;
  documentAuthor: string;
  documentSubject: string;
}

export function isReceiptFormat(value: unknown): value is ReceiptFormat {
  return value === "A4" || value === "80mm";
}

export function receiptFormatLabel(format: ReceiptFormat): string {
  return format === "A4" ? "A4 PDF" : "80 mm PDF";
}

/** `RC-000174` → `retro-chibi-receipt_RC-000174_A4.pdf`. */
export function receiptFilename(saleCode: string, format: ReceiptFormat): string {
  const safeCode = saleCode.trim().replace(/[^A-Za-z0-9_-]+/g, "-") || "receipt";
  return `retro-chibi-receipt_${safeCode}_${format}.pdf`;
}

function trimOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * The last format is a device preference, not a business setting. Corrupt or
 * unavailable storage always falls back to A4 so a download can still proceed.
 */
export function readReceiptFormat(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window === "undefined"
    ? null
    : window.localStorage,
): ReceiptFormat {
  try {
    const stored = storage?.getItem(RECEIPT_FORMAT_STORAGE_KEY);
    return isReceiptFormat(stored) ? stored : DEFAULT_RECEIPT_FORMAT;
  } catch {
    return DEFAULT_RECEIPT_FORMAT;
  }
}

export function writeReceiptFormat(
  format: ReceiptFormat,
  storage: Pick<Storage, "setItem"> | null | undefined = typeof window === "undefined"
    ? null
    : window.localStorage,
): void {
  try {
    storage?.setItem(RECEIPT_FORMAT_STORAGE_KEY, format);
  } catch {
    // Private-mode storage can be read-only; the download still works.
  }
}

export function buildReceiptData(
  sale: SaleDetail,
  meta: ReceiptMeta,
  format: ReceiptFormat,
): ReceiptData {
  const businessName = trimOrNull(meta.business.business_name) ?? "Retro Chibi";
  const receiptFooter = trimOrNull(meta.receipt.receipt_footer) ?? DEFAULT_RECEIPT_FOOTER;

  return {
    format,
    filename: receiptFilename(sale.sale_code, format),
    businessName,
    address: trimOrNull(meta.business.address),
    phone: trimOrNull(meta.business.phone),
    email: trimOrNull(meta.business.email),
    logoUrl: trimOrNull(meta.business.logo_url),
    saleCode: sale.sale_code,
    soldAtLabel: formatDateTime(sale.sold_at),
    customerName: trimOrNull(sale.customer_name),
    customerPhone: trimOrNull(sale.customer_phone),
    paymentMethodName: sale.payment_method_name,
    items: sale.items.map((item) => ({
      name: item.product_name,
      sku: item.sku,
      quantity: item.quantity,
      unitPricePaise: item.unit_price_paise,
      lineTotalPaise: item.line_total_paise,
      quantityLabel: String(item.quantity),
      unitPriceLabel: formatPaise(item.unit_price_paise),
      lineTotalLabel: formatPaise(item.line_total_paise),
    })),
    totalPaise: sale.total_paise,
    totalLabel: formatPaise(sale.total_paise),
    footer: receiptFooter,
    isVoid: sale.status === "void",
    voidedAtLabel: sale.voided_at ? formatDateTime(sale.voided_at) : null,
    documentTitle: `Retro Chibi receipt ${sale.sale_code}`,
    documentAuthor: "Retro Chibi",
    documentSubject: "Sale receipt",
  };
}
