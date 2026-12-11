import { describe, expect, it } from "vitest";
import {
  buildInventoryHref,
  hasActiveFilters,
  normaliseInventoryQuery,
  parseInventoryQuery,
  sanitiseQueryForRole,
} from "./query";
import { DEFAULT_INVENTORY_QUERY } from "./query";

function params(input: string): URLSearchParams {
  return new URLSearchParams(input);
}

describe("inventory URL state", () => {
  it("parses every filter and keeps defaults clean", () => {
    expect(parseInventoryQuery(params("")).query).toEqual(DEFAULT_INVENTORY_QUERY);
    expect(
      parseInventoryQuery(
        params("q=tote&category=cat-1&stock=low&sort=stock_asc&page=2&size=50&include_archived=1"),
      ).query,
    ).toEqual({
      q: "tote",
      category: "cat-1",
      stock: "low",
      sort: "stock_asc",
      page: 2,
      size: 50,
      includeArchived: true,
    });
  });

  it("falls back with inline notices on malformed values", () => {
    const parsed = parseInventoryQuery(params("stock=torn&sort=cheap&page=0&size=7"));

    expect(parsed.query.stock).toBe("all");
    expect(parsed.query.sort).toBe("name_asc");
    expect(parsed.query.page).toBe(1);
    expect(parsed.query.size).toBe(25);
    expect(parsed.notices.length).toBeGreaterThan(0);
  });

  it("serialises non-default state in a stable order", () => {
    expect(
      buildInventoryHref({
        q: "tote",
        category: "cat-1",
        stock: "low",
        sort: "stock_desc",
        page: 3,
        size: 10,
        includeArchived: true,
      }),
    ).toBe(
      "/inventory?q=tote&category=cat-1&stock=low&sort=stock_desc&page=3&size=10&include_archived=1",
    );
    expect(buildInventoryHref(DEFAULT_INVENTORY_QUERY)).toBe("/inventory");
  });

  it("removes archived state for Staff but keeps it for the Owner", () => {
    const archived = {
      ...DEFAULT_INVENTORY_QUERY,
      stock: "archived" as const,
      includeArchived: true,
      page: 4,
    };

    expect(sanitiseQueryForRole(archived, true)).toEqual(archived);
    expect(sanitiseQueryForRole(archived, false)).toMatchObject({
      stock: "all",
      includeArchived: false,
      page: 1,
    });
  });

  it("detects active filters and normalises input", () => {
    expect(hasActiveFilters(DEFAULT_INVENTORY_QUERY)).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_INVENTORY_QUERY, sort: "stock_desc" })).toBe(false);
    expect(hasActiveFilters({ ...DEFAULT_INVENTORY_QUERY, q: "tote" })).toBe(true);
    expect(
      normaliseInventoryQuery({
        ...DEFAULT_INVENTORY_QUERY,
        q: "  tote  ",
        page: Number.NaN,
      }),
    ).toMatchObject({ q: "tote", page: 1, size: 25 });
  });
});
