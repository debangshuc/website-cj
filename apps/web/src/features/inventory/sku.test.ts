import { describe, expect, it } from "vitest";
import { SKU_PATTERN, normaliseSku, sanitiseSkuInput, validateSku } from "./sku";

describe("SKU validation", () => {
  it("accepts letters, numbers, dots, dashes and underscores", () => {
    for (const sku of ["SKU-000001", "sku_1", "A.B-2", "AB"]) {
      expect(SKU_PATTERN.test(sku)).toBe(true);
      expect(validateSku(sku)).toBeNull();
    }
  });

  it("requires 2–40 characters and a leading letter or number", () => {
    expect(validateSku("")).toBe("Enter or generate a SKU.");
    expect(validateSku("A")).toBe("SKU must be at least 2 characters.");
    expect(validateSku("_AB")).toMatch(/Start with a letter or number/);
    expect(validateSku("A".repeat(41))).toMatch(/40 characters or fewer/);
    expect(validateSku("AB CD")).toMatch(/letters, numbers/);
  });

  it("trims and caps typing without changing the submit value", () => {
    expect(normaliseSku("  SKU-1  ")).toBe("SKU-1");
    expect(sanitiseSkuInput("A".repeat(50))).toHaveLength(40);
  });
});
