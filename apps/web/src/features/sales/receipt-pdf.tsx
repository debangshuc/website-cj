/**
 * Receipt PDF document (08-screens/07 §7.2–7.3). This module is imported
 * lazily only when a download starts, so `@react-pdf/renderer` stays out of
 * the sale-detail route's initial bundle.
 *
 * A4 uses 210 × 297 mm with 16 mm margins; 80 mm thermal uses 3 mm margins and
 * a content-derived page height (120–500 mm). Text is real, selectable text.
 */

import { Document, Font, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";
import type { ReceiptData } from "./receipt-data";

const MM = 72 / 25.4;

const A4_WIDTH = 210 * MM;
const A4_HEIGHT = 297 * MM;
const THERMAL_WIDTH = 80 * MM;
const THERMAL_MARGIN = 3 * MM;
const THERMAL_MIN_HEIGHT = 120 * MM;
const THERMAL_MAX_HEIGHT = 500 * MM;

const INK = "rgb(35, 31, 28)";
const MUTED = "rgb(107, 98, 89)";
const RULE = "rgb(216, 208, 197)";

export const RECEIPT_FONT_FAMILY = "Manrope";
export const RECEIPT_RUPEE_FONT_FAMILY = "NotoSansRupee";
const FALLBACK_FONT_FAMILY = "Helvetica";

let fontsRegistered = false;

/**
 * Register Manrope once. The same module is used by the browser (public URL)
 * and the Node PDF tests (a local path); if either load fails, the renderer
 * retries with the base-14 Helvetica fallback instead of blocking a receipt.
 */
export function registerReceiptFonts(): void {
  if (fontsRegistered) {
    return;
  }

  fontsRegistered = true;
  const runningInNode =
    typeof window === "undefined" &&
    typeof process !== "undefined" &&
    typeof process.cwd === "function";
  const base = runningInNode ? `${process.cwd().replace(/\\/g, "/")}/public/fonts` : "/fonts";

  Font.register({
    family: RECEIPT_FONT_FAMILY,
    fonts: [
      { src: `${base}/manrope-400.woff`, fontWeight: 400 },
      { src: `${base}/manrope-600.woff`, fontWeight: 600 },
      { src: `${base}/manrope-700.woff`, fontWeight: 700 },
    ],
  });

  /*
   * Manrope's Latin subset has no U+20B9 (₹). This Noto Sans Devanagari subset
   * carries the rupee glyph (and no digits), so only the symbol uses it and
   * the amounts keep Manrope's tabular figures.
   */
  Font.register({
    family: RECEIPT_RUPEE_FONT_FAMILY,
    fonts: [
      { src: `${base}/noto-sans-devanagari-400.woff`, fontWeight: 400 },
      { src: `${base}/noto-sans-devanagari-600.woff`, fontWeight: 600 },
      { src: `${base}/noto-sans-devanagari-700.woff`, fontWeight: 700 },
    ],
  });
}

function textLines(value: string | null): number {
  if (!value) {
    return 0;
  }

  return value
    .split(/\r?\n/)
    .reduce((lines, line) => lines + Math.max(1, Math.ceil(line.trim().length / 82)), 0);
}

/** Space reserved below the absolute-positioned A4 header block. */
export function a4HeaderHeightPt(data: ReceiptData): number {
  const addressLines = textLines(data.address);
  const contactLines = textLines([data.phone, data.email].filter(Boolean).join(" · ")) || 1;

  const voidReserve = data.isVoid ? 34 : 0;

  return (
    (66 + Math.max(0, addressLines - 1) * 3.2 + Math.max(0, contactLines - 1) * 3.2) * MM +
    voidReserve
  );
}

/** Space reserved below the absolute-positioned 80 mm header block. */
export function thermalHeaderHeightPt(data: ReceiptData): number {
  const addressLines = textLines(data.address);
  const contactLines = textLines(data.phone) || 1;

  return (
    (44 +
      addressLines * 2.6 +
      contactLines * 2.6 +
      (data.isVoid ? 10 : 0) +
      (data.customerName || data.customerPhone ? 3 : 0)) *
    MM
  );
}

/** A4 is fixed; thermal height tracks the line count and clamps at 500 mm. */
export function thermalPageHeightPt(data: ReceiptData): number {
  const itemHeight = data.items.reduce(
    (height, item) => height + (item.name.length > 30 ? 17 : 13),
    0,
  );
  const heightMm = Math.min(
    THERMAL_MAX_HEIGHT / MM,
    Math.max(THERMAL_MIN_HEIGHT / MM, thermalHeaderHeightPt(data) / MM + itemHeight + 55),
  );

  return heightMm * MM;
}

const styles = StyleSheet.create({
  a4Page: {
    width: A4_WIDTH,
    height: A4_HEIGHT,
    paddingTop: 16 * MM,
    paddingHorizontal: 16 * MM,
    paddingBottom: 20 * MM,
    color: INK,
    fontSize: 9.5,
    lineHeight: 1.4,
  },
  a4FixedHeader: {
    position: "absolute",
    top: 16 * MM,
    left: 16 * MM,
    right: 16 * MM,
  },
  thermalPage: {
    width: THERMAL_WIDTH,
    paddingTop: THERMAL_MARGIN,
    paddingHorizontal: THERMAL_MARGIN,
    paddingBottom: 10 * MM,
    color: INK,
    fontSize: 9.5,
    lineHeight: 1.35,
  },
  thermalFixedHeader: {
    position: "absolute",
    top: THERMAL_MARGIN,
    left: THERMAL_MARGIN,
    right: THERMAL_MARGIN,
  },
  thermalContext: {
    marginTop: 5,
    paddingTop: 3,
    borderTopWidth: 0.5,
    borderTopColor: INK,
    fontSize: 7.2,
    color: MUTED,
  },
  rupee: { fontFamily: RECEIPT_RUPEE_FONT_FAMILY },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 11,
    borderBottomWidth: 1,
    borderBottomColor: RULE,
  },
  businessBlock: { flex: 1, minWidth: 0 },
  logo: { width: 54, height: 54, objectFit: "contain" },
  businessName: {
    fontSize: 17,
    fontWeight: 700,
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  address: { marginTop: 3, fontSize: 8.5, color: MUTED },
  contact: { marginTop: 2, fontSize: 8.5, color: MUTED },
  receiptTitle: {
    marginTop: 17,
    fontSize: 13,
    fontWeight: 700,
  },
  metaRow: {
    marginTop: 5,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 16,
    fontSize: 9,
  },
  metaStrong: { fontWeight: 700 },
  infoRows: { marginTop: 12, gap: 3 },
  infoRow: { flexDirection: "row", gap: 8 },
  infoLabel: { width: 58, color: MUTED },
  infoValue: { flex: 1 },
  tableHeader: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "flex-end",
    paddingBottom: 5,
    borderBottomWidth: 1,
    borderBottomColor: INK,
    fontSize: 8.5,
    color: MUTED,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
  },
  itemName: { fontSize: 10, fontWeight: 600 },
  itemSku: { marginTop: 1, fontSize: 7.5, color: MUTED },
  colItem: { flex: 1, paddingRight: 8 },
  colQty: { width: 38, textAlign: "right" },
  colUnit: { width: 82, textAlign: "right" },
  colAmount: { width: 88, textAlign: "right", fontWeight: 600 },
  totalRule: {
    marginTop: 10,
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: INK,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "baseline",
    gap: 14,
  },
  totalLabel: { fontSize: 10, fontWeight: 700 },
  totalValue: { fontSize: 13, fontWeight: 700 },
  closing: { marginTop: 18, fontSize: 8.5, color: MUTED },
  pageFooter: {
    position: "absolute",
    left: 16 * MM,
    right: 16 * MM,
    paddingTop: 5,
    borderTopWidth: 0.5,
    borderTopColor: RULE,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: MUTED,
  },
  voidStamp: {
    position: "absolute",
    top: "40%",
    left: 0,
    right: 0,
    textAlign: "center",
    transform: "rotate(-18deg)",
    fontSize: 88,
    fontWeight: 700,
    letterSpacing: 10,
    opacity: 0.14,
  },
  voidNotice: {
    marginTop: 10,
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderWidth: 1,
    borderColor: "rgb(180, 83, 60)",
    color: "rgb(154, 71, 52)",
    fontSize: 8.5,
    fontWeight: 600,
  },

  /* 80 mm */
  thermalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingBottom: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
  },
  thermalLogo: { width: 30, height: 30, objectFit: "contain" },
  thermalName: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  thermalAddress: { marginTop: 2, fontSize: 7.2, color: MUTED, lineHeight: 1.3 },
  thermalContact: { marginTop: 1, fontSize: 7.2, color: MUTED },
  thermalTitle: {
    marginTop: 9,
    fontSize: 9.5,
    fontWeight: 700,
  },
  thermalSaleCode: { marginTop: 3, fontSize: 9, fontWeight: 700 },
  thermalDate: { marginTop: 1, fontSize: 8, color: MUTED },
  thermalInfo: { marginTop: 7, gap: 2, fontSize: 8.5 },
  thermalRule: { marginTop: 8, borderTopWidth: 0.5, borderTopColor: INK },
  thermalItem: {
    paddingVertical: 5,
    borderBottomWidth: 0.5,
    borderBottomColor: RULE,
  },
  thermalItemName: { fontSize: 9.5, fontWeight: 600 },
  thermalItemSku: { marginTop: 1, fontSize: 7, color: MUTED },
  thermalItemLine: {
    marginTop: 2,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    fontSize: 8.5,
  },
  thermalAmount: { fontWeight: 700 },
  thermalTotal: {
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: INK,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  thermalTotalLabel: { fontSize: 11, fontWeight: 700 },
  thermalTotalValue: { fontSize: 13, fontWeight: 700 },
  thermalClosing: { marginTop: 12, fontSize: 8, color: MUTED },
  thermalFooter: {
    position: "absolute",
    left: THERMAL_MARGIN,
    right: THERMAL_MARGIN,
    paddingTop: 3,
    borderTopWidth: 0.5,
    borderTopColor: RULE,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 6.3,
    color: MUTED,
  },
  thermalVoidStamp: {
    position: "absolute",
    top: "42%",
    left: 0,
    right: 0,
    textAlign: "center",
    transform: "rotate(-18deg)",
    fontSize: 50,
    fontWeight: 700,
    letterSpacing: 5,
    opacity: 0.16,
  },
  thermalVoidNotice: {
    marginTop: 6,
    paddingVertical: 3,
    paddingHorizontal: 5,
    borderWidth: 0.8,
    borderColor: "rgb(180, 83, 60)",
    color: "rgb(154, 71, 52)",
    fontSize: 7.5,
    fontWeight: 600,
  },
});

function Logo({ dataUrl, thermal }: { dataUrl: string | null; thermal: boolean }) {
  if (!dataUrl) {
    return null;
  }

  // eslint-disable-next-line jsx-a11y/alt-text -- React-PDF Image, not an HTML img
  return <Image src={dataUrl} style={thermal ? styles.thermalLogo : styles.logo} />;
}

function BusinessHeader({
  data,
  logoDataUrl,
  thermal,
}: {
  data: ReceiptData;
  logoDataUrl: string | null;
  thermal: boolean;
}) {
  const contact = [data.phone, thermal ? null : data.email].filter(Boolean).join(" · ");

  return (
    <View style={thermal ? styles.thermalHeader : styles.header}>
      <Logo dataUrl={logoDataUrl} thermal={thermal} />
      <View style={styles.businessBlock}>
        <Text style={thermal ? styles.thermalName : styles.businessName}>{data.businessName}</Text>
        {data.address ? (
          <Text style={thermal ? styles.thermalAddress : styles.address}>{data.address}</Text>
        ) : null}
        {contact ? (
          <Text style={thermal ? styles.thermalContact : styles.contact}>{contact}</Text>
        ) : null}
      </View>
    </View>
  );
}

function VoidNotice({ data, thermal }: { data: ReceiptData; thermal: boolean }) {
  if (!data.isVoid) {
    return null;
  }

  return (
    <Text style={thermal ? styles.thermalVoidNotice : styles.voidNotice}>
      VOID{data.voidedAtLabel ? ` · Voided on ${data.voidedAtLabel}` : ""}
    </Text>
  );
}

function VoidStamp({ thermal }: { thermal: boolean }) {
  return (
    <Text fixed style={thermal ? styles.thermalVoidStamp : styles.voidStamp}>
      VOID
    </Text>
  );
}

type MoneyStyle = (typeof styles)[keyof typeof styles];

/**
 * Draws the rupee symbol with a font that actually contains U+20B9. Manrope's
 * Latin subset does not, which previously produced a missing glyph in every
 * amount. Digits stay in Manrope.
 */
function MoneyText({
  value,
  style,
  rupeeFontFamily,
}: {
  value: string;
  style?: MoneyStyle;
  rupeeFontFamily: string;
}) {
  if (!value.startsWith("₹")) {
    return <Text style={style}>{value}</Text>;
  }

  return (
    <Text style={style}>
      <Text style={[styles.rupee, { fontFamily: rupeeFontFamily }]}>₹</Text>
      {value.slice(1)}
    </Text>
  );
}

function PageFooter({
  data,
  thermal,
  pageHeight,
}: {
  data: ReceiptData;
  thermal: boolean;
  pageHeight: number;
}) {
  const top = thermal ? pageHeight - 18 * MM : pageHeight - 20 * MM;

  return (
    <View fixed style={[thermal ? styles.thermalFooter : styles.pageFooter, { top }]}>
      <Text>{data.saleCode}</Text>
      <Text
        render={({ pageNumber, totalPages }) =>
          totalPages > 1 ? `Page ${pageNumber} of ${totalPages}` : data.format
        }
      />
    </View>
  );
}

function ReceiptInfoRows({ data, thermal }: { data: ReceiptData; thermal: boolean }) {
  if (thermal) {
    return (
      <View style={styles.thermalInfo}>
        {data.customerName || data.customerPhone ? (
          <Text>
            Customer: {[data.customerName, data.customerPhone].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        <Text>Payment: {data.paymentMethodName}</Text>
      </View>
    );
  }

  return (
    <View style={styles.infoRows}>
      {data.customerName || data.customerPhone ? (
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Customer</Text>
          <Text style={styles.infoValue}>
            {[data.customerName, data.customerPhone].filter(Boolean).join(" · ")}
          </Text>
        </View>
      ) : null}
      <View style={styles.infoRow}>
        <Text style={styles.infoLabel}>Payment</Text>
        <Text style={styles.infoValue}>{data.paymentMethodName}</Text>
      </View>
    </View>
  );
}

function A4Receipt({
  data,
  logoDataUrl,
  fontFamily,
  rupeeFontFamily,
}: {
  data: ReceiptData;
  logoDataUrl: string | null;
  fontFamily: string;
  rupeeFontFamily: string;
}) {
  return (
    <Page
      size={[A4_WIDTH, A4_HEIGHT]}
      style={[styles.a4Page, { fontFamily, paddingTop: 16 * MM + a4HeaderHeightPt(data) }]}
    >
      <View fixed style={styles.a4FixedHeader}>
        <BusinessHeader data={data} logoDataUrl={logoDataUrl} thermal={false} />

        <Text style={styles.receiptTitle}>SALE RECEIPT</Text>
        <View style={styles.metaRow}>
          <Text>
            Receipt no. <Text style={styles.metaStrong}>{data.saleCode}</Text>
          </Text>
          <Text>Date: {data.soldAtLabel}</Text>
        </View>

        <VoidNotice data={data} thermal={false} />
        <ReceiptInfoRows data={data} thermal={false} />

        <View style={styles.tableHeader}>
          <Text style={styles.colItem}>Item</Text>
          <Text style={styles.colQty}>Qty</Text>
          <Text style={styles.colUnit}>Unit price</Text>
          <Text style={styles.colAmount}>Amount</Text>
        </View>
      </View>

      {data.items.map((item, index) => (
        <View key={`${item.sku}-${index}`} style={styles.tableRow} wrap={false}>
          <View style={styles.colItem}>
            <Text style={styles.itemName}>{item.name}</Text>
            {item.sku ? <Text style={styles.itemSku}>{item.sku}</Text> : null}
          </View>
          <Text style={styles.colQty}>{item.quantityLabel}</Text>
          <MoneyText
            rupeeFontFamily={rupeeFontFamily}
            style={styles.colUnit}
            value={item.unitPriceLabel}
          />
          <MoneyText
            rupeeFontFamily={rupeeFontFamily}
            style={styles.colAmount}
            value={item.lineTotalLabel}
          />
        </View>
      ))}

      <View style={styles.totalRule}>
        <Text style={styles.totalLabel}>Total</Text>
        <MoneyText
          rupeeFontFamily={rupeeFontFamily}
          style={styles.totalValue}
          value={data.totalLabel}
        />
      </View>

      <Text style={styles.closing}>{data.footer}</Text>

      {data.isVoid ? <VoidStamp thermal={false} /> : null}
      <PageFooter data={data} pageHeight={A4_HEIGHT} thermal={false} />
    </Page>
  );
}

function ThermalReceipt({
  data,
  logoDataUrl,
  fontFamily,
  rupeeFontFamily,
}: {
  data: ReceiptData;
  logoDataUrl: string | null;
  fontFamily: string;
  rupeeFontFamily: string;
}) {
  const pageHeight = thermalPageHeightPt(data);

  return (
    <Page
      size={[THERMAL_WIDTH, pageHeight]}
      style={[
        styles.thermalPage,
        {
          fontFamily,
          paddingTop: THERMAL_MARGIN + thermalHeaderHeightPt(data),
        },
      ]}
      wrap
    >
      <View fixed style={styles.thermalFixedHeader}>
        <BusinessHeader data={data} logoDataUrl={logoDataUrl} thermal />

        <Text style={styles.thermalTitle}>SALE RECEIPT</Text>
        <Text style={styles.thermalSaleCode}>{data.saleCode}</Text>
        <Text style={styles.thermalDate}>{data.soldAtLabel}</Text>

        <ReceiptInfoRows data={data} thermal />
        <VoidNotice data={data} thermal />
        <Text style={styles.thermalContext}>Item · Qty × unit price · Amount</Text>
      </View>

      {data.items.map((item, index) => (
        <View key={`${item.sku}-${index}`} style={styles.thermalItem} wrap={false}>
          <Text style={styles.thermalItemName}>{item.name}</Text>
          {item.sku ? <Text style={styles.thermalItemSku}>{item.sku}</Text> : null}
          <View style={styles.thermalItemLine}>
            <Text>
              {item.quantityLabel} ×{" "}
              <MoneyText rupeeFontFamily={rupeeFontFamily} value={item.unitPriceLabel} />
            </Text>
            <MoneyText
              rupeeFontFamily={rupeeFontFamily}
              style={styles.thermalAmount}
              value={item.lineTotalLabel}
            />
          </View>
        </View>
      ))}

      <View style={styles.thermalTotal}>
        <Text style={styles.thermalTotalLabel}>TOTAL</Text>
        <MoneyText
          rupeeFontFamily={rupeeFontFamily}
          style={styles.thermalTotalValue}
          value={data.totalLabel}
        />
      </View>

      <Text style={styles.thermalClosing}>{data.footer}</Text>

      {data.isVoid ? <VoidStamp thermal /> : null}
      <PageFooter data={data} pageHeight={pageHeight} thermal />
    </Page>
  );
}

export interface ReceiptDocumentProps {
  data: ReceiptData;
  logoDataUrl?: string | null;
  /** Used only when Manrope cannot be loaded. */
  fontFamily?: string;
  /** Font used only for the ₹ symbol. */
  rupeeFontFamily?: string;
}

export function ReceiptDocument({
  data,
  logoDataUrl = null,
  fontFamily = RECEIPT_FONT_FAMILY,
  rupeeFontFamily = RECEIPT_RUPEE_FONT_FAMILY,
}: ReceiptDocumentProps) {
  registerReceiptFonts();

  return (
    <Document
      author={data.documentAuthor}
      subject={data.documentSubject}
      title={data.documentTitle}
    >
      {data.format === "80mm" ? (
        <ThermalReceipt
          data={data}
          fontFamily={fontFamily}
          logoDataUrl={logoDataUrl}
          rupeeFontFamily={rupeeFontFamily}
        />
      ) : (
        <A4Receipt
          data={data}
          fontFamily={fontFamily}
          logoDataUrl={logoDataUrl}
          rupeeFontFamily={rupeeFontFamily}
        />
      )}
    </Document>
  );
}

async function renderBlob(
  data: ReceiptData,
  logoDataUrl: string | null,
  fontFamily: string,
  rupeeFontFamily: string,
): Promise<Blob> {
  return await pdf(
    <ReceiptDocument
      data={data}
      fontFamily={fontFamily}
      logoDataUrl={logoDataUrl}
      rupeeFontFamily={rupeeFontFamily}
    />,
  ).toBlob();
}

/** Production entrypoint: a PDF Blob for the browser download/share flow. */
export async function renderReceiptPdf(
  data: ReceiptData,
  logoDataUrl: string | null = null,
): Promise<Blob> {
  try {
    return await renderBlob(data, logoDataUrl, RECEIPT_FONT_FAMILY, RECEIPT_RUPEE_FONT_FAMILY);
  } catch {
    /* A font fetch/CDN failure must not block a receipt; Helvetica is base-14. */
    return await renderBlob(data, logoDataUrl, FALLBACK_FONT_FAMILY, FALLBACK_FONT_FAMILY);
  }
}
