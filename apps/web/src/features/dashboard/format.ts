import { formatPaise } from "@/lib/format";

const ONE_LAKH_PAISE = 10_000_000;
const ONE_CRORE_PAISE = 1_000_000_000;

function trimTrailingZeros(value: string): string {
  return value.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
}

/**
 * Compact KPI money: full rupees below ₹1 lakh, then `₹1.84L` / `₹1.2Cr`
 * (08-screens/02 §4.1). The caller exposes the full value in a tooltip.
 */
export function formatCompactInr(paise: number): string {
  const absolute = Math.abs(paise);
  const sign = paise < 0 ? "-" : "";

  if (absolute >= ONE_CRORE_PAISE) {
    return `${sign}₹${trimTrailingZeros((absolute / ONE_CRORE_PAISE).toFixed(2))}Cr`;
  }

  if (absolute >= ONE_LAKH_PAISE) {
    return `${sign}₹${trimTrailingZeros((absolute / ONE_LAKH_PAISE).toFixed(2))}L`;
  }

  return formatPaise(paise);
}

/** `41.16` → `41.2%`; unavailable values become an em dash. */
export function formatMarginPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }

  return `${value.toFixed(1)}%`;
}

/** Y-axis ticks in compact INR: `₹0`, `₹50k`, `₹1L`, `₹1.2Cr`. */
export function formatInrAxis(paise: number): string {
  const absolute = Math.abs(paise);

  if (absolute === 0) {
    return "₹0";
  }

  if (absolute >= ONE_CRORE_PAISE) {
    return `₹${trimTrailingZeros((absolute / ONE_CRORE_PAISE).toFixed(1))}Cr`;
  }

  if (absolute >= ONE_LAKH_PAISE) {
    return `₹${trimTrailingZeros((absolute / ONE_LAKH_PAISE).toFixed(1))}L`;
  }

  if (absolute >= 100_000) {
    return `₹${Math.round(absolute / 100_000)}k`;
  }

  return `₹${Math.round(absolute / 100)}`;
}
