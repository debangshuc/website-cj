import { describe, expect, it } from "vitest";
import { buildDashboardHref, parseDashboardQuery } from "./query";

const TODAY = "2026-12-08";

function params(init: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams(init);
}

describe("dashboard URL state", () => {
  it("defaults to the last 30 IST days", () => {
    expect(parseDashboardQuery(params(), TODAY)).toEqual({
      query: { from: "2026-11-09", to: "2026-12-08" },
      preset: "last30",
      notice: null,
    });
  });

  it("reads a custom range and detects a matching preset", () => {
    expect(parseDashboardQuery(params({ from: "2026-12-02", to: "2026-12-08" }), TODAY)).toEqual({
      query: { from: "2026-12-02", to: "2026-12-08" },
      preset: "last7",
      notice: null,
    });

    expect(parseDashboardQuery(params({ from: "2026-11-10", to: "2026-12-08" }), TODAY)).toEqual({
      query: { from: "2026-11-10", to: "2026-12-08" },
      preset: null,
      notice: null,
    });
  });

  it("falls back to the default and explains an invalid range", () => {
    expect(parseDashboardQuery(params({ from: "2026-12-09", to: "2026-12-08" }), TODAY)).toEqual({
      query: { from: "2026-11-09", to: "2026-12-08" },
      preset: "last30",
      notice: "That date range isn't available. Showing the last 30 days.",
    });
  });

  it("writes both dates to the root URL", () => {
    expect(buildDashboardHref({ from: "2026-11-09", to: "2026-12-08" })).toBe(
      "/?from=2026-11-09&to=2026-12-08",
    );
  });
});
