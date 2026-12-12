import { describe, expect, it } from "vitest";
import { staffSaleDetail, SALE_DETAIL, SALE_DETAIL_VOID } from "@/test/sales-fixtures";
import {
  buildReceiptData,
  DEFAULT_RECEIPT_FORMAT,
  readReceiptFormat,
  receiptFilename,
  RECEIPT_FORMAT_STORAGE_KEY,
  writeReceiptFormat,
  type ReceiptMeta,
} from "./receipt-data";

const META: ReceiptMeta = {
  business: {
    business_name: "Retro Chibi",
    address: "123 Example Street, City, State 000000",
    phone: "+91 98765 43210",
    email: "hello@retrochibi.in",
    logo_url: "https://cdn.retrochibi.test/branding/logo.webp",
  },
  receipt: { receipt_footer: "See you again soon." },
  timezone: "Asia/Kolkata",
  currency: "INR",
};

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("buildReceiptData", () => {
  it("maps the sale snapshots and business profile for A4", () => {
    const data = buildReceiptData(SALE_DETAIL, META, "A4");

    expect(data).toMatchObject({
      format: "A4",
      filename: "retro-chibi-receipt_RC-000174_A4.pdf",
      businessName: "Retro Chibi",
      address: "123 Example Street, City, State 000000",
      phone: "+91 98765 43210",
      email: "hello@retrochibi.in",
      logoUrl: "https://cdn.retrochibi.test/branding/logo.webp",
      saleCode: "RC-000174",
      soldAtLabel: "08 Dec 2026, 2:31 PM",
      customerName: "A. Sharma",
      customerPhone: "98765 43210",
      paymentMethodName: "UPI",
      totalPaise: 92_700,
      totalLabel: "₹927.00",
      footer: "See you again soon.",
      isVoid: false,
      voidedAtLabel: null,
      documentTitle: "Retro Chibi receipt RC-000174",
      documentAuthor: "Retro Chibi",
      documentSubject: "Sale receipt",
    });

    expect(data.items).toEqual([
      {
        name: "Chibi Tote Bag",
        sku: "SKU-000003",
        quantity: 2,
        unitPricePaise: 39_900,
        lineTotalPaise: 79_800,
        quantityLabel: "2",
        unitPriceLabel: "₹399.00",
        lineTotalLabel: "₹798.00",
      },
      {
        name: "Chibi Enamel Pin",
        sku: "SKU-000012",
        quantity: 1,
        unitPricePaise: 12_900,
        lineTotalPaise: 12_900,
        quantityLabel: "1",
        unitPriceLabel: "₹129.00",
        lineTotalLabel: "₹129.00",
      },
    ]);
  });

  it("uses the 80 mm filename and keeps the same snapshots", () => {
    const data = buildReceiptData(SALE_DETAIL, META, "80mm");

    expect(data.filename).toBe("retro-chibi-receipt_RC-000174_80mm.pdf");
    expect(data.format).toBe("80mm");
    expect(data.items.map((item) => item.name)).toEqual(["Chibi Tote Bag", "Chibi Enamel Pin"]);
  });

  it("never copies cost, profit, margin or the internal note", () => {
    const data = buildReceiptData(SALE_DETAIL, META, "A4");
    const serialized = JSON.stringify(data);

    expect(serialized).not.toContain("cost");
    expect(serialized).not.toContain("profit");
    expect(serialized).not.toContain("margin");
    expect(serialized).not.toContain("Gift wrap");
    expect(serialized).not.toContain("48.2");
    expect(data.items[0]).not.toHaveProperty("unit_cost_paise");
    expect(data.items[0]).not.toHaveProperty("line_cost_paise");
    expect(data.items[0]).not.toHaveProperty("line_profit_paise");
    expect(data).not.toHaveProperty("note");

    const staffData = buildReceiptData(staffSaleDetail(), META, "A4");
    expect(JSON.stringify(staffData)).not.toContain("cost");
    expect(JSON.stringify(staffData)).not.toContain("profit");
  });

  it("marks a voided sale without exposing the void reason", () => {
    const data = buildReceiptData(SALE_DETAIL_VOID, META, "A4");

    expect(data.isVoid).toBe(true);
    expect(data.voidedAtLabel).toBe("08 Dec 2026, 2:45 PM");
    expect(JSON.stringify(data)).not.toContain("Wrong quantity entered");
  });

  it("falls back to the standard thank-you line when the footer is empty", () => {
    const data = buildReceiptData(
      SALE_DETAIL,
      { ...META, receipt: { receipt_footer: null } },
      "A4",
    );

    expect(data.footer).toBe("Thank you for shopping with Retro Chibi.");
  });

  it("omits empty customer/contact fields and defaults a blank business name", () => {
    const data = buildReceiptData(
      { ...SALE_DETAIL, customer_name: null, customer_phone: null },
      {
        business: {
          business_name: "  ",
          address: "",
          phone: null,
          email: "",
          logo_url: null,
        },
        receipt: { receipt_footer: "  " },
      },
      "80mm",
    );

    expect(data.businessName).toBe("Retro Chibi");
    expect(data.customerName).toBeNull();
    expect(data.customerPhone).toBeNull();
    expect(data.address).toBeNull();
    expect(data.phone).toBeNull();
    expect(data.email).toBeNull();
    expect(data.logoUrl).toBeNull();
    expect(data.footer).toBe("Thank you for shopping with Retro Chibi.");
  });
});

describe("receipt filenames", () => {
  it("identifies the sale and format", () => {
    expect(receiptFilename("RC-000174", "A4")).toBe("retro-chibi-receipt_RC-000174_A4.pdf");
    expect(receiptFilename("RC-000174", "80mm")).toBe("retro-chibi-receipt_RC-000174_80mm.pdf");
  });

  it("removes unsafe filename characters", () => {
    expect(receiptFilename("RC 000174/../x", "A4")).toBe("retro-chibi-receipt_RC-000174-x_A4.pdf");
  });
});

describe("receipt format preference", () => {
  it("defaults to A4 and remembers a valid device choice", () => {
    const storage = memoryStorage();

    expect(readReceiptFormat(storage)).toBe(DEFAULT_RECEIPT_FORMAT);
    writeReceiptFormat("80mm", storage);
    expect(readReceiptFormat(storage)).toBe("80mm");
    expect(storage.getItem(RECEIPT_FORMAT_STORAGE_KEY)).toBe("80mm");
  });

  it("ignores corrupt or unavailable storage", () => {
    expect(readReceiptFormat(memoryStorage({ [RECEIPT_FORMAT_STORAGE_KEY]: "letter" }))).toBe("A4");
    expect(
      readReceiptFormat({
        getItem: () => {
          throw new Error("QuotaExceeded");
        },
      }),
    ).toBe("A4");
    expect(() =>
      writeReceiptFormat("A4", {
        setItem: () => {
          throw new Error("QuotaExceeded");
        },
      }),
    ).not.toThrow();
  });
});
