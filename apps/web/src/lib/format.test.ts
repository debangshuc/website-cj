import { describe, expect, it } from "vitest";
import {
  formatCount,
  formatDate,
  formatDateTime,
  formatPaise,
  formatRelativeTime,
  initialFor,
} from "./format";

describe("formatPaise", () => {
  it("uses Indian grouping and two decimals", () => {
    expect(formatPaise(18000)).toBe("₹180.00");
    expect(formatPaise(12345600)).toBe("₹1,23,456.00");
    expect(formatPaise(0)).toBe("₹0.00");
  });
});

describe("counts and dates", () => {
  it("groups counts for Indian English", () => {
    expect(formatCount(1204)).toBe("1,204");
  });

  it("formats business dates in Asia/Kolkata", () => {
    expect(formatDate("2026-12-08T09:12:00Z")).toBe("08 Dec 2026");
    expect(formatDateTime("2026-12-08T09:12:00Z")).toBe("08 Dec 2026, 2:42 PM");
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2026-12-11T12:00:00Z").getTime();

  it("uses compact relative units", () => {
    expect(formatRelativeTime("2026-12-11T11:59:40Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-12-11T11:45:00Z", now)).toBe("15 mins ago");
    expect(formatRelativeTime("2026-12-11T10:00:00Z", now)).toBe("2 h ago");
    expect(formatRelativeTime("2026-12-09T12:00:00Z", now)).toBe("2 d ago");
  });

  it("falls back to an absolute date after 30 days", () => {
    expect(formatRelativeTime("2026-10-01T12:00:00Z", now)).toBe("01 Oct 2026");
  });
});

describe("initialFor", () => {
  it("returns a safe uppercase initial", () => {
    expect(initialFor("chibi tote")).toBe("C");
    expect(initialFor("   ")).toBe("?");
  });
});
