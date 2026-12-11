import { describe, expect, it } from "vitest";
import type { PaymentMethod } from "./types";
import {
  normaliseBusinessValues,
  validateBusiness,
  validatePaymentName,
  validateReceiptFooter,
  validateThreshold,
} from "./validation";

const METHODS: PaymentMethod[] = [
  { id: "pm-cash", name: "Cash", is_active: true, sort_order: 10 },
  { id: "pm-upi", name: "UPI", is_active: true, sort_order: 20 },
];

describe("business validation", () => {
  it("accepts a valid profile and trims stored text", () => {
    const values = {
      business_name: "  Retro Chibi  ",
      address: "  12 Bun Lane  ",
      phone: "  +91 98765 43210  ",
      email: "  hello@retrochibi.test  ",
    };

    expect(validateBusiness(values)).toEqual({});
    expect(normaliseBusinessValues(values)).toEqual({
      business_name: "Retro Chibi",
      address: "12 Bun Lane",
      phone: "+91 98765 43210",
      email: "hello@retrochibi.test",
    });
  });

  it("requires a name between 2 and 120 characters", () => {
    const base = { address: "", phone: "", email: "" };

    expect(validateBusiness({ ...base, business_name: " " }).business_name).toBeTruthy();
    expect(validateBusiness({ ...base, business_name: "A" }).business_name).toBeTruthy();
    expect(
      validateBusiness({ ...base, business_name: "A".repeat(121) }).business_name,
    ).toBeTruthy();
    expect(validateBusiness({ ...base, business_name: "AB" }).business_name).toBeUndefined();
  });

  it("validates the phone character set and email format", () => {
    const base = { business_name: "Retro Chibi", address: "" };

    expect(validateBusiness({ ...base, phone: "call me", email: "" }).phone).toBe(
      "Use digits, spaces, +, - and parentheses only.",
    );
    expect(validateBusiness({ ...base, phone: "123".repeat(11), email: "" }).phone).toBeTruthy();
    expect(
      validateBusiness({ ...base, phone: "(033) 4000-1234", email: "" }).phone,
    ).toBeUndefined();
    expect(validateBusiness({ ...base, phone: "", email: "nope" }).email).toBe(
      "Enter a valid email address.",
    );
    expect(validateBusiness({ ...base, phone: "", email: "a@b.co" }).email).toBeUndefined();
  });

  it("limits the address to 300 characters", () => {
    expect(
      validateBusiness({
        business_name: "Retro Chibi",
        address: "a".repeat(301),
        phone: "",
        email: "",
      }).address,
    ).toBe("Keep the address to 300 characters or fewer.");
  });
});

describe("inventory and receipt validation", () => {
  it("accepts whole numbers inside the threshold range", () => {
    expect(validateThreshold("0")).toBeNull();
    expect(validateThreshold("5")).toBeNull();
    expect(validateThreshold("100000")).toBeNull();
    expect(validateThreshold(" 42 ")).toBeNull();
  });

  it("rejects empty, decimal and out-of-range thresholds", () => {
    expect(validateThreshold("")).toBeTruthy();
    expect(validateThreshold("1.5")).toBeTruthy();
    expect(validateThreshold("-1")).toBeTruthy();
    expect(validateThreshold("100001")).toBeTruthy();
  });

  it("limits the receipt footer to 300 characters", () => {
    expect(validateReceiptFooter("Thank you")).toBeNull();
    expect(validateReceiptFooter("a".repeat(301))).toBe(
      "Keep the receipt footer to 300 characters or fewer.",
    );
  });
});

describe("payment method validation", () => {
  it("rejects empty and overlong names", () => {
    expect(validatePaymentName("  ", METHODS)).toBe("Enter a payment method name.");
    expect(validatePaymentName("a".repeat(41), METHODS)).toBe(
      "Keep the name to 40 characters or fewer.",
    );
  });

  it("rejects a duplicate name case-insensitively", () => {
    expect(validatePaymentName("cash", METHODS)).toBe(
      "A payment method with this name already exists.",
    );
    expect(validatePaymentName("  UPI  ", METHODS)).toBe(
      "A payment method with this name already exists.",
    );
  });

  it("allows the current name while renaming", () => {
    expect(validatePaymentName("Cash", METHODS, "pm-cash")).toBeNull();
    expect(validatePaymentName("Bank Transfer", METHODS)).toBeNull();
  });
});
