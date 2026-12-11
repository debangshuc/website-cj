/** Formatting helpers shared by list screens (07-design-system.md §13). */

const INR = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const COUNT = new Intl.NumberFormat("en-IN");

const BUSINESS_TIME_ZONE = "Asia/Kolkata";

/** `18000` → `₹180.00`; money is always integer paise (06-api-contract.md §3). */
export function formatPaise(paise: number): string {
  return INR.format(paise / 100);
}

/** `1204` → `1,204`. */
export function formatCount(value: number): string {
  return COUNT.format(value);
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

/** `08 Dec 2026, 2:31 PM` in Asia/Kolkata. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);

  return `${formatDate(iso)}, ${time}`;
}

function plural(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? "" : "s"} ago`;
}

/**
 * Compact secondary hint for the Updated column. Anything older than 30 days
 * falls back to an absolute date so the table never says "14 months ago".
 */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();

  if (Number.isNaN(then)) {
    return "—";
  }

  const seconds = Math.round((now - then) / 1000);

  if (seconds < 0) {
    return "Just now";
  }

  if (seconds < 60) {
    return "Just now";
  }

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) {
    return plural(minutes, "min");
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours} h ago`;
  }

  const days = Math.floor(hours / 24);

  if (days <= 30) {
    return `${days} d ago`;
  }

  return formatDate(iso);
}

/** Initial used by the neutral image placeholder. */
export function initialFor(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}
