import { describe, expect, it } from "vitest";
import { allowedGranularities, bucketLabel, rollUpTrend, summariseChart } from "./chart-data";
import { formatCompactInr, formatInrAxis, formatMarginPct } from "./format";
import type { DashboardTrendBucket } from "./types";

const TREND: DashboardTrendBucket[] = [
  {
    bucket: "2026-11-16",
    revenue_paise: 1000000,
    profit_paise: 400000,
    units_sold: 20,
    sales_count: 4,
  },
  {
    bucket: "2026-11-17",
    revenue_paise: 2000000,
    profit_paise: 800000,
    units_sold: 30,
    sales_count: 6,
  },
  {
    bucket: "2026-11-23",
    revenue_paise: 3000000,
    profit_paise: 1200000,
    units_sold: 40,
    sales_count: 10,
  },
];

describe("dashboard chart data", () => {
  it("only offers granularities at or above the API bucket size", () => {
    expect(allowedGranularities("day")).toEqual(["day", "week", "month"]);
    expect(allowedGranularities("week")).toEqual(["week", "month"]);
    expect(allowedGranularities("month")).toEqual(["month"]);
  });

  it("rolls day buckets up to weeks without losing totals", () => {
    const weekly = rollUpTrend(TREND, "week");

    expect(weekly).toHaveLength(2);
    expect(weekly[0]).toMatchObject({
      bucket: "2026-11-16",
      revenuePaise: 3000000,
      profitPaise: 1200000,
      unitsSold: 50,
      salesCount: 10,
    });
    expect(weekly[1]).toMatchObject({ bucket: "2026-11-23", unitsSold: 40 });
    expect(weekly.reduce((sum, bucket) => sum + bucket.unitsSold, 0)).toBe(90);
  });

  it("rolls day buckets up to months", () => {
    const monthly = rollUpTrend(
      [...TREND, { bucket: "2026-12-01", units_sold: 5, sales_count: 1 }],
      "month",
    );

    expect(monthly.map((bucket) => bucket.bucket)).toEqual(["2026-11-01", "2026-12-01"]);
    expect(monthly[0].salesCount).toBe(20);
    expect(monthly[1].unitsSold).toBe(5);
  });

  it("labels day, week and month buckets", () => {
    expect(bucketLabel("2026-11-16", "day")).toEqual({
      short: "16 Nov",
      full: "16 Nov 2026",
    });
    expect(bucketLabel("2026-11-16", "week")).toEqual({
      short: "16 Nov",
      full: "16–22 Nov 2026",
    });
    expect(bucketLabel("2026-11-01", "month")).toEqual({
      short: "Nov 2026",
      full: "November 2026",
    });
  });

  it("summarises Owner money and Staff units for screen readers", () => {
    const buckets = rollUpTrend(TREND, "week");

    expect(summariseChart(buckets, true)).toBe(
      "Revenue was ₹60,000.00 and gross profit ₹24,000.00 across 20 sales.",
    );
    expect(summariseChart(buckets, false)).toBe("90 units were sold across 20 sales.");
  });

  it("formats KPI, axis and margin values", () => {
    expect(formatCompactInr(18425000)).toBe("₹1.84L");
    expect(formatCompactInr(5234000)).toBe("₹52,340.00");
    expect(formatCompactInr(1200000000)).toBe("₹1.2Cr");
    expect(formatInrAxis(0)).toBe("₹0");
    expect(formatInrAxis(5000000)).toBe("₹50k");
    expect(formatInrAxis(10000000)).toBe("₹1L");
    expect(formatMarginPct(41.16)).toBe("41.2%");
    expect(formatMarginPct(null)).toBe("—");
  });
});
