import { describe, expect, it } from "vitest";
import { makeProduct } from "@/test/inventory-fixtures";
import { stockQuantityLabel, stockStatusInfo } from "./stock";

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
