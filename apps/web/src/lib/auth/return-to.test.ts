import { describe, expect, it } from "vitest";
import { buildLoginPath, sanitizeReturnTo } from "./return-to";

describe("sanitizeReturnTo", () => {
  it("keeps an internal path with query and hash", () => {
    expect(sanitizeReturnTo("/inventory?q=pin#results")).toBe("/inventory?q=pin#results");
  });

  it("falls back for empty and missing values", () => {
    expect(sanitizeReturnTo(null)).toBe("/");
    expect(sanitizeReturnTo(undefined)).toBe("/");
    expect(sanitizeReturnTo("")).toBe("/");
    expect(sanitizeReturnTo("   ")).toBe("/");
  });

  it("rejects absolute and protocol-relative targets", () => {
    expect(sanitizeReturnTo("https://evil.example")).toBe("/");
    expect(sanitizeReturnTo("//evil.example")).toBe("/");
    expect(sanitizeReturnTo("///evil.example")).toBe("/");
    expect(sanitizeReturnTo("javascript:alert(1)")).toBe("/");
  });

  it("rejects backslash and encoded redirect tricks", () => {
    expect(sanitizeReturnTo("/\\evil.example")).toBe("/");
    expect(sanitizeReturnTo("/%2F%2Fevil.example")).toBe("/");
    expect(sanitizeReturnTo("/%5Cevil.example")).toBe("/");
  });

  it("rejects control characters", () => {
    expect(sanitizeReturnTo("/inventory\nLocation: https://evil.example")).toBe("/");
  });

  it("supports a custom fallback", () => {
    expect(sanitizeReturnTo("https://evil.example", "/sales")).toBe("/sales");
  });
});

describe("buildLoginPath", () => {
  it("builds a clean login path without a destination", () => {
    expect(buildLoginPath(null)).toBe("/login");
    expect(buildLoginPath("/")).toBe("/login");
  });

  it("encodes a validated internal destination and a reason", () => {
    expect(buildLoginPath("/inventory?q=pin", "expired")).toBe(
      "/login?returnTo=%2Finventory%3Fq%3Dpin&reason=expired",
    );
  });

  it("drops an unsafe destination but keeps the reason", () => {
    expect(buildLoginPath("//evil.example", "inactive")).toBe("/login?reason=inactive");
  });
});
