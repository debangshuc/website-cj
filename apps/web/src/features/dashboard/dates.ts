/**
 * Business-date helpers for the dashboard. Dates are inclusive IST calendar
 * days and travel to the API as `YYYY-MM-DD`. Arithmetic runs in UTC so a
 * DST-free calendar day never shifts; only "today" comes from Asia/Kolkata.
 */

export const BUSINESS_TIME_ZONE = "Asia/Kolkata";
export const DEFAULT_RANGE_DAYS = 30;
export const MAX_RANGE_DAYS = 731;

export const DATE_PRESETS = ["today", "last7", "last30", "this_month", "last_month"] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  today: "Today",
  last7: "Last 7 days",
  last30: "Last 30 days",
  this_month: "This month",
  last_month: "Last month",
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export interface DateRange {
  from: string;
  to: string;
}

/** Today's business date in Asia/Kolkata, formatted `YYYY-MM-DD`. */
export function istToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function toUtc(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function fromUtc(value: number): string {
  const date = new Date(value);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

export function addDays(value: string, days: number): string {
  return fromUtc(toUtc(value) + days * DAY_MS);
}

export function daysInclusive(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS) + 1;
}

export function startOfMonth(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

export function endOfMonth(value: string): string {
  const [year, month] = value.split("-").map(Number);
  return fromUtc(Date.UTC(year, month, 0));
}

export function previousMonth(value: string): string {
  const [year, month] = value.split("-").map(Number);
  return fromUtc(Date.UTC(year, month - 2, 1));
}

/** Inclusive preset range for the selected IST business day. */
export function presetRange(preset: DatePreset, today: string): DateRange {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "last7":
      return { from: addDays(today, -6), to: today };
    case "this_month":
      return { from: startOfMonth(today), to: today };
    case "last_month": {
      const start = previousMonth(today);
      return { from: start, to: endOfMonth(start) };
    }
    case "last30":
    default:
      return { from: addDays(today, -(DEFAULT_RANGE_DAYS - 1)), to: today };
  }
}

export function defaultRange(today: string): DateRange {
  return presetRange("last30", today);
}

/** Which preset an arbitrary `from`/`to` pair represents, or `null`. */
export function detectDatePreset(from: string, to: string, today: string): DatePreset | null {
  for (const preset of DATE_PRESETS) {
    const range = presetRange(preset, today);

    if (range.from === from && range.to === to) {
      return preset;
    }
  }

  return null;
}

/** `null` when valid, otherwise customer-facing copy for the inline error. */
export function validateRange(from: string, to: string, today: string): string | null {
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return "Choose both dates.";
  }

  if (from > to) {
    return "The start date must be on or before the end date.";
  }

  if (to > today) {
    return "Future dates aren't available.";
  }

  if (daysInclusive(from, to) > MAX_RANGE_DAYS) {
    return "Choose a range of 731 days or fewer.";
  }

  return null;
}

const DAY_SHORT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

const FULL_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "short",
  year: "numeric",
});

const MONTH_LONG_YEAR = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

function dateFor(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** `8 Dec 2026` for a date-only value. */
export function formatFullDate(value: string): string {
  return FULL_DATE.format(dateFor(value));
}

/** `8 Dec` for a date-only value. */
export function formatDayShort(value: string): string {
  return DAY_SHORT.format(dateFor(value));
}

/** `Dec 2026` for a date-only value. */
export function formatMonthShort(value: string): string {
  return MONTH_YEAR.format(dateFor(value));
}

/** `December 2026` for a date-only value. */
export function formatMonthLong(value: string): string {
  return MONTH_LONG_YEAR.format(dateFor(value));
}

/**
 * `9 Nov – 8 Dec 2026`, `8 Dec 2026`, or `28 Dec 2025 – 5 Jan 2026` for the
 * header and card context. Matches the range label in 08-screens/02 §3.
 */
export function formatRangeLabel(from: string, to: string): string {
  if (from === to) {
    return FULL_DATE.format(dateFor(from));
  }

  if (from.slice(0, 4) !== to.slice(0, 4)) {
    return `${FULL_DATE.format(dateFor(from))} – ${FULL_DATE.format(dateFor(to))}`;
  }

  return `${DAY_SHORT.format(dateFor(from))} – ${DAY_SHORT.format(dateFor(to))} ${to.slice(0, 4)}`;
}

/**
 * Auto granularity mirrors the API (08-screens/02 §6): <=31 days = day,
 * <=120 days = week, otherwise month. The chart may roll this up further but
 * never requests a finer bucket than the endpoint returns.
 */
export function serverGranularity(from: string, to: string): "day" | "week" | "month" {
  const days = daysInclusive(from, to);

  if (days <= 31) {
    return "day";
  }

  if (days <= 120) {
    return "week";
  }

  return "month";
}
