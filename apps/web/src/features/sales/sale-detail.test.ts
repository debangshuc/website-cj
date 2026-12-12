import { describe, expect, it } from "vitest";
import { SALE_DETAIL, SALE_DETAIL_VOID } from "@/test/sales-fixtures";
import {
  formatMarginPercentValue,
  isSaleId,
  saleItemsLabel,
  saleMarginPercent,
  saleUnits,
  validateVoidReason,
  withSaleMargin,
} from "./sale-detail";

describe("sale detail helpers", () => {
  it("recognises UUID sale ids and rejects malformed route values", () => {
    expect(isSaleId(SALE_DETAIL.id)).toBe(true);
    expect(isSaleId("not-a-sale")).toBe(false);
    expect(isSaleId("")).toBe(false);
  });
  it("counts units across line items", () => {
    expect(saleUnits(SALE_DETAIL)).toBe(3);
    expect(saleUnits({ items: [] })).toBe(0);
  });

  it("labels item and unit counts", () => {
    expect(saleItemsLabel(SALE_DETAIL)).toBe("2 items · 3 units");
    expect(saleItemsLabel({ items: [] })).toBe("0 items · 0 units");
  });

  it("uses the API margin and falls back to a recomputed one", () => {
    expect(saleMarginPercent(SALE_DETAIL)).toBe(SALE_DETAIL.gross_margin_pct);

    const withoutMargin = { ...SALE_DETAIL };
    delete withoutMargin.gross_margin_pct;
    expect(saleMarginPercent(withoutMargin)).toBe(48.22);

    expect(saleMarginPercent({ ...withoutMargin, total_paise: 0 })).toBeNull();
    expect(formatMarginPercentValue(48.22)).toBe("48.2%");
    expect(formatMarginPercentValue(null)).toBe("—");
  });

  it("adds the margin to a void response", () => {
    const withoutMargin = { ...SALE_DETAIL_VOID };
    delete withoutMargin.gross_margin_pct;

    expect(withSaleMargin(withoutMargin).gross_margin_pct).toBe(48.22);
  });

  it("validates a trimmed 3–300 character void reason", () => {
    expect(validateVoidReason("")).toBe("Add a reason of at least 3 characters.");
    expect(validateVoidReason("  ab  ")).toBe("Add a reason of at least 3 characters.");
    expect(validateVoidReason("  abc  ")).toBeNull();
    expect(validateVoidReason("x".repeat(300))).toBeNull();
    expect(validateVoidReason("x".repeat(301))).toBe("Add a reason of 300 characters or fewer.");
  });
});
