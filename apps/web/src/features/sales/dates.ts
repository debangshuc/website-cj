/**
 * Business-date helpers for the sales list. Dates are inclusive IST calendar
 * days, passed to the API as `YYYY-MM-DD`. Arithmetic runs in UTC so a DST-free
 * calendar day never shifts; only "today" comes from Asia/Kolkata.
 */

export const BUSINESS_TIME_ZONE = "Asia/Kolkata";
export const DEFAULT_RANGE_DAYS = 30;
export const MAX_RANGE_DAYS = 731;

export const DATE_PRESETS = [
  "today",
  "last7",
  "last30",
  "this_month",
  "last_month",
  "custom",
] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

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

export function presetRange(preset: Exclude<DatePreset, "custom">, today: string): DateRange {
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

/** Which preset an arbitrary `from`/`to` pair represents, or `custom`. */
export function detectDatePreset(from: string, to: string, today: string): DatePreset {
  for (const preset of DATE_PRESETS) {
    if (preset === "custom") {
      continue;
    }

    const range = presetRange(preset, today);

    if (range.from === from && range.to === to) {
      return preset;
    }
  }

  return "custom";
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

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const DAY_MONTH = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
});

const DAY_ONLY = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
});

const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "short",
  year: "numeric",
});

function dateFor(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** `08 Dec 2026` for a date-only value. */
export function formatBusinessDate(value: string): string {
  return SHORT_DATE.format(dateFor(value));
}

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  today: "Today",
  last7: "Last 7 days",
  last30: "Last 30 days",
  this_month: "This month",
  last_month: "Last month",
  custom: "Custom",
};

/**
 * Compact range label for the summary strip and the mobile chip:
 * `Last 30 days`, `08–11 Dec 2026`, `28 Nov – 11 Dec 2026`, `28 Dec 2025 – 05 Jan 2026`.
 */
export function rangeLabel(from: string, to: string, today: string): string {
  const preset = detectDatePreset(from, to, today);

  if (preset !== "custom") {
    return DATE_PRESET_LABELS[preset];
  }

  const fromDate = dateFor(from);
  const toDate = dateFor(to);
  const sameYear = fromDate.getUTCFullYear() === toDate.getUTCFullYear();
  const sameMonth = sameYear && fromDate.getUTCMonth() === toDate.getUTCMonth();

  if (sameMonth) {
    return `${DAY_ONLY.format(fromDate)}–${SHORT_DATE.format(toDate)}`;
  }

  if (sameYear) {
    return `${DAY_MONTH.format(fromDate)} – ${SHORT_DATE.format(toDate)}`;
  }

  return `${SHORT_DATE.format(fromDate)} – ${SHORT_DATE.format(toDate)}`;
}

/** `December` heading context used by the custom-range dialog. */
export function monthYearLabel(value: string): string {
  return MONTH_YEAR.format(dateFor(value));
}

/* -------------------------------------------------------------------------- */
/* Record-sale date and time (08-screens/06-sale-entry.md §5, 09 §5.4)        */
/* -------------------------------------------------------------------------- */

/** Asia/Kolkata has no DST, so every business instant is `+05:30`. */
export const BUSINESS_UTC_OFFSET = "+05:30";
export const FUTURE_SALE_TOLERANCE_MS = 5 * 60_000;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface BusinessDateTime {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:mm`, 24-hour */
  time: string;
}

/** Current IST wall-clock date and time, split for the date/time inputs. */
export function nowInBusinessTime(now: Date = new Date()): BusinessDateTime {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";

  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
  };
}

export function isValidBusinessTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

/**
 * Converts a date + 24-hour time entered in IST to an absolute instant.
 * Returns `null` for an invalid date or time so the caller can block submit.
 */
export function saleInstant(date: string, time: string): Date | null {
  if (!isIsoDate(date) || !isValidBusinessTime(time)) {
    return null;
  }

  return new Date(`${date}T${time}:00${BUSINESS_UTC_OFFSET}`);
}

/**
 * The API rejects `sold_at` later than now + 5 minutes (09 §5.4). The UI uses
 * the same tolerance so a today sale with a future clock time is caught inline.
 */
export function isFutureSale(date: string, time: string, now: Date = new Date()): boolean {
  const instant = saleInstant(date, time);

  if (!instant || Number.isNaN(instant.getTime())) {
    return false;
  }

  return instant.getTime() > now.getTime() + FUTURE_SALE_TOLERANCE_MS;
}

/** `2026-12-08T14:31:00+05:30` for `POST /sales`; null when invalid. */
export function saleSoldAt(date: string, time: string): string | null {
  if (!isIsoDate(date) || !isValidBusinessTime(time)) {
    return null;
  }

  return `${date}T${time}:00${BUSINESS_UTC_OFFSET}`;
}

/** `8 Dec 2026, 2:31 PM` for the confirmation dialog. */
export function formatSaleDateTimeLabel(date: string, time: string): string {
  const instant = saleInstant(date, time);

  if (!instant) {
    return `${date} ${time}`;
  }

  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(instant);

  return `${formatBusinessDate(date)}, ${clock}`;
}
