import { describe, expect, it } from "vitest";
import { isAuthPath, isProtectedPath } from "./proxy";

describe("proxy route classification", () => {
  it("treats the auth screens as public", () => {
    expect(isAuthPath("/login")).toBe(true);
    expect(isAuthPath("/forgot-password")).toBe(true);
    expect(isAuthPath("/reset-password")).toBe(true);
    expect(isAuthPath("/invite")).toBe(true);
    expect(isAuthPath("/login-extra")).toBe(false);
  });

  it("protects application routes and the access-denied screen", () => {
    expect(isProtectedPath("/")).toBe(true);
    expect(isProtectedPath("/reports")).toBe(true);
    expect(isProtectedPath("/unauthorized")).toBe(true);
    expect(isProtectedPath("/login")).toBe(false);
    expect(isProtectedPath("/design-system")).toBe(true);
    expect(isProtectedPath("/brand/logo.jpeg")).toBe(false);
    expect(isProtectedPath("/_next/static/chunk.js")).toBe(false);
    expect(isProtectedPath("/favicon.ico")).toBe(false);
  });
});
