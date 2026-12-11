import { describe, expect, it } from "vitest";
import {
  addProductToCart,
  applyProductIssues,
  applyStockConflicts,
  buildSaleCreateInput,
  cartIssues,
  cartIsValid,
  cartTotals,
  changeLineQuantity,
  createClientReference,
  formatPaiseInput,
  MAX_CART_LINES,
  mergeDuplicateLines,
  needsConfirmation,
  normaliseLinePrice,
  parseRupeeInput,
  productToCartLine,
  removeLine,
  setLinePriceText,
  setLineQuantity,
  validateCustomerName,
  validateCustomerPhone,
  validateNote,
} from "./entry";
import type { SaleEntryProduct } from "./types";

function product(overrides: Partial<SaleEntryProduct> & { id: string }): SaleEntryProduct {
  return {
    name: `Product ${overrides.id}`,
    sku: `SKU-${overrides.id}`,
    selling_price_paise: 39_900,
    purchase_price_paise: 18_000,
    stock_quantity: 10,
    low_stock_threshold: 5,
    stock_status: "in",
    image_url: null,
    is_active: true,
    ...overrides,
  };
}

const TOTE = product({ id: "tote", name: "Chibi Tote Bag", sku: "SKU-TOTE" });
const PIN = product({
  id: "pin",
  name: "Chibi Enamel Pin",
  sku: "SKU-PIN",
  selling_price_paise: 12_900,
  purchase_price_paise: 4_000,
  stock_quantity: 3,
});

describe("record sale cart", () => {
  it("adds a product at quantity 1 with its listed selling price", () => {
    const result = addProductToCart([], TOTE);

    expect(result.added).toBe(true);
    expect(result.cart).toHaveLength(1);
    expect(result.cart[0]).toMatchObject({
      productId: "tote",
      quantity: 1,
      quantityText: "1",
      unitPricePaise: 39_900,
      listedPricePaise: 39_900,
      available: 10,
    });
  });

  it("merges repeated products and stops at available stock", () => {
    let cart = addProductToCart([], PIN).cart;
    cart = addProductToCart(cart, PIN).cart;
    cart = addProductToCart(cart, PIN).cart;

    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(3);
    expect(cart[0].quantityWarning).toBe("Only 3 available.");

    const overflow = addProductToCart(cart, PIN);
    expect(overflow.added).toBe(false);
    expect(overflow.flashId).toBe("pin");
    expect(overflow.cart[0].quantity).toBe(3);
    expect(overflow.message).toBe("Only 3 available.");
  });

  it("rejects out-of-stock, archived and over-limit additions", () => {
    expect(addProductToCart([], product({ id: "out", stock_quantity: 0 }))).toMatchObject({
      added: false,
      message: "Product out is out of stock.",
    });
    expect(addProductToCart([], product({ id: "archived", is_active: false }))).toMatchObject({
      added: false,
    });

    const full = Array.from({ length: MAX_CART_LINES }, (_, index) =>
      productToCartLine(product({ id: `p-${index}`, stock_quantity: 4 })),
    );
    expect(addProductToCart(full, TOTE).message).toBe(
      `A sale can have at most ${MAX_CART_LINES} lines.`,
    );
  });

  it("clamps quantity changes to 1…available and keeps the line", () => {
    let cart = addProductToCart([], PIN).cart;

    cart = setLineQuantity(cart, "pin", "5");
    expect(cart[0]).toMatchObject({ quantity: 3, quantityText: "3" });
    expect(cart[0].quantityWarning).toBe("Only 3 available.");

    cart = setLineQuantity(cart, "pin", "0");
    expect(cart[0].quantity).toBe(1);
    expect(cart[0].quantityWarning).toBe("Quantity must be at least 1.");

    cart = setLineQuantity(cart, "pin", "");
    expect(cart[0].quantity).toBe(1);

    cart = changeLineQuantity(cart, "pin", 1);
    expect(cart[0].quantity).toBe(2);
  });

  it("removes a line without touching the others", () => {
    let cart = addProductToCart([], TOTE).cart;
    cart = addProductToCart(cart, PIN).cart;

    expect(removeLine(cart, "tote").map((line) => line.productId)).toEqual(["pin"]);
  });
});

describe("price override and totals", () => {
  it("parses and formats rupee input without floating point drift", () => {
    expect(parseRupeeInput("399")).toEqual({ paise: 39_900, error: null });
    expect(parseRupeeInput("₹1,299.5")).toEqual({ paise: 129_950, error: null });
    expect(parseRupeeInput("0")).toEqual({ paise: 0, error: null });
    expect(parseRupeeInput("")).toEqual({ paise: null, error: "Enter a price." });
    expect(parseRupeeInput("-5")).toEqual({ paise: null, error: "Enter a valid price." });
    expect(parseRupeeInput("1.234").error).toBe("Enter a valid price.");
    expect(formatPaiseInput(129_950)).toBe("1299.50");
  });

  it("marks an override and normalises the field on blur", () => {
    let cart = addProductToCart([], TOTE).cart;
    cart = setLinePriceText(cart, "tote", "299");
    expect(cart[0].unitPricePaise).toBe(29_900);
    expect(cart[0].unitPricePaise).not.toBe(cart[0].listedPricePaise);

    cart = normaliseLinePrice(cart, "tote");
    expect(cart[0].priceText).toBe("299.00");

    cart = setLinePriceText(cart, "tote", "12.");
    expect(cart[0].priceError).toBe("Enter a valid price.");
    expect(cartIsValid(cart)).toBe(false);
  });

  it("computes the AC-20 totals with snapshotted costs", () => {
    let cart = addProductToCart([], TOTE).cart;
    cart = changeLineQuantity(cart, "tote", 1);
    cart = addProductToCart(cart, PIN).cart;

    const totals = cartTotals(cart, true);
    expect(totals.items).toBe(2);
    expect(totals.units).toBe(3);
    expect(totals.totalPaise).toBe(92_700);
    expect(totals.totalCostPaise).toBe(40_000);
    expect(totals.grossProfitPaise).toBe(52_700);
    expect(totals.grossMarginPct).toBeCloseTo(56.85, 1);

    expect(cartTotals(cart, false)).toMatchObject({
      totalCostPaise: null,
      grossProfitPaise: null,
      grossMarginPct: null,
    });
  });

  it("requests confirmation only for the documented triggers", () => {
    expect(needsConfirmation({ totalPaise: 92_700, overrideCount: 0, backdated: false })).toBe(
      false,
    );
    expect(needsConfirmation({ totalPaise: 1_000_000, overrideCount: 0, backdated: false })).toBe(
      true,
    );
    expect(needsConfirmation({ totalPaise: 100, overrideCount: 1, backdated: false })).toBe(true);
    expect(needsConfirmation({ totalPaise: 100, overrideCount: 0, backdated: true })).toBe(true);
  });
});

describe("stock conflicts", () => {
  it("keeps the cart, lowers available and reports each affected line", () => {
    let cart = addProductToCart([], TOTE).cart;
    cart = setLineQuantity(cart, "tote", "3");

    const next = applyStockConflicts(cart, [
      { product_id: "tote", requested: 3, available: 2, product_name: "Chibi Tote Bag" },
    ]);

    expect(next).toHaveLength(1);
    expect(next[0].quantity).toBe(3);
    expect(next[0].available).toBe(2);
    expect(next[0].stockIssue).toEqual({ requested: 3, available: 2 });
    expect(cartIssues(next)[0].message).toContain("Only 2 available");
    expect(cartIsValid(next)).toBe(false);

    const fixed = setLineQuantity(next, "tote", "2");
    expect(fixed[0].stockIssue).toBeNull();
    expect(cartIsValid(fixed)).toBe(true);
  });

  it("reports archived products separately", () => {
    const cart = addProductToCart([], TOTE).cart;
    const next = applyProductIssues(
      cart,
      ["tote"],
      "This product is no longer available for sale.",
    );

    expect(next[0].productIssue).toBe("This product is no longer available for sale.");
    expect(cartIssues(next)[0].message).toBe("This product is no longer available for sale.");
  });

  it("merges duplicate products as a fallback", () => {
    const cart = addProductToCart([], TOTE).cart;
    const duplicate = { ...cart[0], quantity: 2, quantityText: "2" };

    expect(mergeDuplicateLines([...cart, duplicate])[0].quantity).toBe(3);
  });
});

describe("validation and payload", () => {
  it("validates phone, name and note lengths", () => {
    expect(validateCustomerPhone("98765 43210")).toBeNull();
    expect(validateCustomerPhone("+91 (98765)-43210")).toBeNull();
    expect(validateCustomerPhone("")).toBeNull();
    expect(validateCustomerPhone("call me")).toBe("Enter a valid phone number.");
    expect(validateCustomerPhone("1".repeat(21))).toBe("Enter a valid phone number.");
    expect(validateCustomerName("x".repeat(121))).toBe("Customer name is too long.");
    expect(validateNote("x".repeat(501))).toBe("Note is too long.");
  });

  it("builds a trimmed POST /sales payload with the shared client reference", () => {
    let cart = addProductToCart([], TOTE).cart;
    cart = setLinePriceText(cart, "tote", "299");

    const payload = buildSaleCreateInput({
      cart,
      clientReference: "0f0b1d3e-7c2a-4f9e-9f8a-2a1b3c4d5e6f",
      soldAt: "2026-12-08T14:31:00+05:30",
      paymentMethodId: "pay-upi",
      customerName: "  A. Sharma  ",
      customerPhone: " ",
      note: "  Gift wrap ",
    });

    expect(payload).toEqual({
      client_reference: "0f0b1d3e-7c2a-4f9e-9f8a-2a1b3c4d5e6f",
      sold_at: "2026-12-08T14:31:00+05:30",
      payment_method_id: "pay-upi",
      customer_name: "A. Sharma",
      customer_phone: null,
      note: "Gift wrap",
      items: [{ product_id: "tote", quantity: 1, unit_price_paise: 29_900 }],
    });
  });

  it("generates a UUID-shaped client reference", () => {
    expect(createClientReference()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(createClientReference()).not.toBe(createClientReference());
  });
});
