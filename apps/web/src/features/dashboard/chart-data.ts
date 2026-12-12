import { formatCount, formatPaise } from "@/lib/format";
import {
  addDays,
  formatDayShort,
  formatFullDate,
  formatMonthLong,
  formatMonthShort,
} from "./dates";
import type { ChartGranularity, DashboardTrendBucket } from "./types";

export interface ChartBucket {
  /** Stable bucket-start key (`YYYY-MM-DD`). */
  bucket: string;
  revenuePaise: number;
  profitPaise: number;
  unitsSold: number;
  salesCount: number;
}

const GRANULARITY_RANK: Record<ChartGranularity, number> = {
  day: 0,
  week: 1,
  month: 2,
};

export function allowedGranularities(server: ChartGranularity): ChartGranularity[] {
  const all: ChartGranularity[] = ["day", "week", "month"];
  return all.filter((option) => GRANULARITY_RANK[option] >= GRANULARITY_RANK[server]);
}

function weekStart(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const offset = (date.getUTCDay() + 6) % 7;
  return addDays(value, -offset);
}

function monthStart(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function emptyBucket(bucket: string): ChartBucket {
  return {
    bucket,
    revenuePaise: 0,
    profitPaise: 0,
    unitsSold: 0,
    salesCount: 0,
  };
}

/**
 * Aggregates server buckets upward to the requested granularity. A finer
 * granularity than the API returned is never fabricated; callers gate the
 * control with `allowedGranularities`.
 */
export function rollUpTrend(
  trend: readonly DashboardTrendBucket[],
  target: ChartGranularity,
): ChartBucket[] {
  const grouped = new Map<string, ChartBucket>();

  for (const item of trend) {
    const key =
      target === "month"
        ? monthStart(item.bucket)
        : target === "week"
          ? weekStart(item.bucket)
          : item.bucket;
    const bucket = grouped.get(key) ?? emptyBucket(key);

    bucket.revenuePaise += item.revenue_paise ?? 0;
    bucket.profitPaise += item.profit_paise ?? 0;
    bucket.unitsSold += item.units_sold;
    bucket.salesCount += item.sales_count;
    grouped.set(key, bucket);
  }

  return [...grouped.values()].sort((left, right) => left.bucket.localeCompare(right.bucket));
}

export interface BucketLabel {
  /** Compact x-axis tick. */
  short: string;
  /** Tooltip and screen-reader label. */
  full: string;
}

export function bucketLabel(bucket: string, granularity: ChartGranularity): BucketLabel {
  if (granularity === "month") {
    return { short: formatMonthShort(bucket), full: formatMonthLong(bucket) };
  }

  if (granularity === "week") {
    const end = addDays(bucket, 6);
    const sameMonth = bucket.slice(0, 7) === end.slice(0, 7);
    return {
      short: formatDayShort(bucket),
      full: sameMonth
        ? `${Number(bucket.slice(8, 10))}–${formatFullDate(end)}`
        : `${formatDayShort(bucket)} – ${formatFullDate(end)}`,
    };
  }

  return { short: formatDayShort(bucket), full: formatFullDate(bucket) };
}

function saleWord(count: number): string {
  return count === 1 ? "sale" : "sales";
}

/** Text alternative under the chart (08-screens/02 §6, §13). */
export function summariseChart(buckets: readonly ChartBucket[], isOwner: boolean): string {
  const totals = buckets.reduce(
    (accumulator, bucket) => ({
      revenue: accumulator.revenue + bucket.revenuePaise,
      profit: accumulator.profit + bucket.profitPaise,
      units: accumulator.units + bucket.unitsSold,
      sales: accumulator.sales + bucket.salesCount,
    }),
    { revenue: 0, profit: 0, units: 0, sales: 0 },
  );

  if (isOwner) {
    return `Revenue was ${formatPaise(totals.revenue)} and gross profit ${formatPaise(
      totals.profit,
    )} across ${formatCount(totals.sales)} ${saleWord(totals.sales)}.`;
  }

  return `${formatCount(totals.units)} units were sold across ${formatCount(totals.sales)} ${saleWord(
    totals.sales,
  )}.`;
}
