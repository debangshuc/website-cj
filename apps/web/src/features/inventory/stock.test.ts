import { describe, expect, it } from "vitest";
import { makeProduct } from "@/test/inventory-fixtures";
import {
  MAX_STOCK_QUANTITY,
  adjustmentReasonLabel,
  formatStockDelta,
  movementTypeInfo,
  parseStockQuantity,
  stockQuantityLabel,
  stockStatusInfo,
} from "./stock";

describe("stock status rules", () => {
  it("maps active stock to in, low and out", () => {
    expect(stockStatusInfo(makeProduct({ name: "In", stock_quantity: 42 })).status).toBe("in");
    expect(
      stockStatusInfo(makeProduct({ name: "Low", stock_quantity: 3, low_stock_threshold: 5 }))
        .status,
    ).toBe("low");
    expect(stockStatusInfo(makeProduct({ name: "Out", stock_quantity: 0 })).status).toBe("out");
  });

  it("archives inactive products before considering stock", () => {
    expect(
      stockStatusInfo(makeProduct({ name: "Retired", is_active: false, stock_quantity: 10 }))
        .status,
    ).toBe("archived");
  });

  it("treats corrupted negative stock as out of stock without hiding it", () => {
    expect(stockStatusInfo(makeProduct({ name: "Broken", stock_quantity: -2 })).status).toBe("out");
    expect(stockQuantityLabel(makeProduct({ name: "Broken", stock_quantity: -2 }))).toBe("-2");
  });

  it("shows stock / threshold only when low", () => {
    expect(
      stockQuantityLabel(makeProduct({ name: "Low", stock_quantity: 3, low_stock_threshold: 5 })),
    ).toBe("3 / 5");
    expect(stockQuantityLabel(makeProduct({ name: "In", stock_quantity: 10 }))).toBe("10");
  });
});

describe("stock operation helpers", () => {
  it("parses whole quantities inside the allowed range", () => {
    expect(parseStockQuantity("24")).toBe(24);
    expect(parseStockQuantity(" 1 ")).toBe(1);
    expect(parseStockQuantity(String(MAX_STOCK_QUANTITY))).toBe(MAX_STOCK_QUANTITY);
  });

  it("rejects empty, fractional, negative and out-of-range quantities", () => {
    for (const value of ["", "0", "-1", "1.5", "abc", String(MAX_STOCK_QUANTITY + 1)]) {
      expect(parseStockQuantity(value)).toBeNull();
    }
  });

  it("formats signed deltas and readable movement metadata", () => {
    expect(formatStockDelta(24)).toBe("+24");
    expect(formatStockDelta(-2)).toBe("-2");
    expect(movementTypeInfo("stock_in")).toMatchObject({ label: "Stock in", tone: "sage" });
    expect(movementTypeInfo("sale")).toMatchObject({ label: "Sale", tone: "slate" });
    expect(movementTypeInfo("void")).toMatchObject({ label: "Void", outline: true });
    expect(movementTypeInfo("adjustment")).toMatchObject({
      label: "Adjustment",
      tone: "ochre",
    });
    expect(adjustmentReasonLabel("count_correction")).toBe("Count correction");
    expect(adjustmentReasonLabel("customer_return")).toBe("Customer return");
  });
});
