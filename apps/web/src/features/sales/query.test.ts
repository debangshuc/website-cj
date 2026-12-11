import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  buildSalesHref,
  defaultSalesQuery,
  hasActiveFilters,
  hasResultFilters,
  normaliseSalesQuery,
  parseSalesQuery,
  sanitiseSalesQueryForRole,
} from "./query";
import type { SalesQuery } from "./types";

const TODAY = "2026-12-11";
const DEFAULT_FROM = "2026-11-12";

function parse(search: string) {
  return parseSalesQuery(new URLSearchParams(search), TODAY);
}

describe("sales URL state", () => {
  it("defaults to the last 30 days, newest first and 25 rows", () => {
    const { query, notices } = parse("");

    expect(query).toEqual({
      q: "",
      from: DEFAULT_FROM,
      to: TODAY,
      payment: "all",
      status: "all",
      product: "all",
      sort: "sold_at_desc",
      page: 1,
      size: 25,
    });
    expect(notices).toEqual([]);
    expect(buildSalesHref(query, TODAY)).toBe("/sales");
  });

  it("reads and canonicalises every supported parameter", () => {
    const { query, notices } = parse(
      "q=%20tote%20&from=2026-12-01&to=2026-12-05&payment=11111111-1111-4111-8111-111111111111&status=void&product=44444444-4444-4444-8444-444444444444&sort=total_desc&page=2&size=50",
    );

    expect(notices).toEqual([]);
    expect(query.q).toBe("tote");
    expect(query.status).toBe("void");
    expect(query.sort).toBe("total_desc");
    expect(query.page).toBe(2);
    expect(query.size).toBe(50);
    expect(buildSalesHref(query, TODAY)).toBe(
      "/sales?q=tote&from=2026-12-01&to=2026-12-05&payment=11111111-1111-4111-8111-111111111111&status=void&product=44444444-4444-4444-8444-444444444444&sort=total_desc&page=2&size=50",
    );
  });

  it("falls back from malformed values with notices", () => {
    const { query, notices } = parse(
      "from=2026-12-20&to=2026-12-01&payment=nope&product=cat-1&status=torn&sort=cheap&page=0&size=7",
    );

    expect(query.from).toBe(DEFAULT_FROM);
    expect(query.to).toBe(TODAY);
    expect(query.payment).toBe("all");
    expect(query.product).toBe("all");
    expect(query.status).toBe("all");
    expect(query.sort).toBe("sold_at_desc");
    expect(query.page).toBe(1);
    expect(query.size).toBe(25);
    expect(notices).toHaveLength(7);
  });

  it("never leaves a future or over-long range in place", () => {
    expect(parse(`from=2026-12-10&to=2026-12-12`).query.to).toBe(TODAY);
    expect(parse(`from=2024-01-01&to=${TODAY}`).query.from).toBe(DEFAULT_FROM);
  });

  it("omits defaults but keeps a custom range and non-default page", () => {
    const query: SalesQuery = {
      ...defaultSalesQuery(TODAY),
      from: "2026-12-01",
      to: "2026-12-05",
      page: 3,
      size: 10,
    };

    expect(buildSalesHref(query, TODAY)).toBe(
      "/sales?from=2026-12-01&to=2026-12-05&page=3&size=10",
    );
  });

  it("keeps the Owner-only profit sort away from Staff", () => {
    const query = { ...defaultSalesQuery(TODAY), sort: "profit_desc" as const };

    expect(sanitiseSalesQueryForRole(query, true)).toEqual(query);
    expect(sanitiseSalesQueryForRole(query, false)).toEqual({
      ...query,
      sort: "sold_at_desc",
      page: 1,
    });
  });

  it("distinguishes result filters from sort-only changes", () => {
    const query = { ...defaultSalesQuery(TODAY), sort: "total_desc" as const };

    expect(hasActiveFilters(query, TODAY)).toBe(true);
    expect(hasResultFilters(query, TODAY)).toBe(false);
    expect(activeFilterCount(query, TODAY)).toBe(1);

    expect(
      hasResultFilters({ ...query, q: "tote", from: "2026-12-01", to: "2026-12-05" }, TODAY),
    ).toBe(true);
  });

  it("normalises control values before they reach state or the URL", () => {
    const query = {
      ...defaultSalesQuery(TODAY),
      q: `  ${"x".repeat(120)}  `,
      from: "2026-12-20",
      to: "2026-12-01",
      payment: "nope",
      product: "nope",
      page: 0,
      size: 7 as SalesQuery["size"],
    };

    const normalised = normaliseSalesQuery(query, TODAY);

    expect(normalised.q).toHaveLength(100);
    expect(normalised.from).toBe(DEFAULT_FROM);
    expect(normalised.to).toBe(TODAY);
    expect(normalised.payment).toBe("all");
    expect(normalised.product).toBe("all");
    expect(normalised.page).toBe(1);
    expect(normalised.size).toBe(25);
  });
});
