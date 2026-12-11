import { describe, expect, it } from "vitest";
import {
  MAX_UNIT_PRICE_PAISE,
  belowCostWarning,
  formatMarginPercent,
  formatPaiseInput,
  marginPercent,
  parseRupeesToPaise,
} from "./money";

describe("parseRupeesToPaise", () => {
  it("parses whole rupees, one decimal and two decimals without floating point", () => {
    expect(parseRupeesToPaise("399")).toEqual({ paise: 39900, error: null });
    expect(parseRupeesToPaise("399.5")).toEqual({ paise: 39950, error: null });
    expect(parseRupeesToPaise("399.50")).toEqual({ paise: 39950, error: null });
    expect(parseRupeesToPaise("₹1,299.00")).toEqual({ paise: 129900, error: null });
    expect(parseRupeesToPaise(" 0.05 ")).toEqual({ paise: 5, error: null });
  });

  it("rejects empty, negative, non-numeric and more than two decimals", () => {
    expect(parseRupeesToPaise("").error).toBe("Enter a price.");
    expect(parseRupeesToPaise("-1").error).toBe("Price cannot be negative.");
    expect(parseRupeesToPaise("12.345").error).toBe("Use at most two decimal places.");
    expect(parseRupeesToPaise("abc").error).toMatch(/valid rupee amount/);
    expect(parseRupeesToPaise("1.2.3").error).toMatch(/valid rupee amount/);
  });

  it("caps the unit price", () => {
    expect(parseRupeesToPaise("1000000").paise).toBe(MAX_UNIT_PRICE_PAISE);
    expect(parseRupeesToPaise("1000000.01").error).toMatch(/cannot be more than/);
  });
});

describe("price display and margin", () => {
  it("formats paise for an input with two decimals", () => {
    expect(formatPaiseInput(39950)).toBe("399.50");
    expect(formatPaiseInput(5)).toBe("0.05");
    expect(formatPaiseInput(0)).toBe("0.00");
  });

  it("calculates gross margin to one decimal and returns null at zero selling price", () => {
    expect(marginPercent(18000, 39900)).toBeCloseTo(54.887, 3);
    expect(formatMarginPercent(18000, 39900)).toBe("54.9%");
    expect(formatMarginPercent(10000, 10000)).toBe("0.0%");
    expect(formatMarginPercent(10000, 0)).toBe("—");
  });

  it("warns below cost without blocking", () => {
    expect(belowCostWarning(40000, 39900)).toBe(
      "Selling price is below purchase price. You will lose money on each sale.",
    );
    expect(belowCostWarning(39900, 39900)).toBeNull();
    expect(belowCostWarning(null, 100)).toBeNull();
  });
});
