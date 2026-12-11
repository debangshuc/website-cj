import { describe, expect, it } from "vitest";
import {
  addDays,
  daysInclusive,
  defaultRange,
  detectDatePreset,
  endOfMonth,
  formatSaleDateTimeLabel,
  isFutureSale,
  isIsoDate,
  istToday,
  nowInBusinessTime,
  presetRange,
  rangeLabel,
  saleInstant,
  saleSoldAt,
  validateRange,
} from "./dates";

const TODAY = "2026-12-11";
const DEFAULT_FROM = "2026-11-12";

describe("sales dates", () => {
  it("derives IST today and validates calendar dates", () => {
    expect(istToday(new Date("2026-12-11T18:29:00Z"))).toBe("2026-12-11");
    expect(istToday(new Date("2026-12-11T18:31:00Z"))).toBe("2026-12-12");

    expect(isIsoDate("2026-12-11")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("11-12-2026")).toBe(false);
  });

  it("computes inclusive presets in IST calendar days", () => {
    expect(defaultRange(TODAY)).toEqual({ from: DEFAULT_FROM, to: TODAY });
    expect(presetRange("today", TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(presetRange("last7", TODAY)).toEqual({ from: "2026-12-05", to: TODAY });
    expect(presetRange("this_month", TODAY)).toEqual({ from: "2026-12-01", to: TODAY });
    expect(presetRange("last_month", TODAY)).toEqual({ from: "2026-11-01", to: "2026-11-30" });

    expect(daysInclusive(DEFAULT_FROM, TODAY)).toBe(30);
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(endOfMonth("2028-02-10")).toBe("2028-02-29");
  });

  it("detects presets and labels custom ranges compactly", () => {
    expect(detectDatePreset(DEFAULT_FROM, TODAY, TODAY)).toBe("last30");
    expect(detectDatePreset("2026-11-01", "2026-11-30", TODAY)).toBe("last_month");
    expect(detectDatePreset("2026-11-28", TODAY, TODAY)).toBe("custom");

    expect(rangeLabel(DEFAULT_FROM, TODAY, TODAY)).toBe("Last 30 days");
    expect(rangeLabel("2026-12-08", TODAY, TODAY)).toBe("08–11 Dec 2026");
    expect(rangeLabel("2026-11-28", TODAY, TODAY)).toBe("28 Nov – 11 Dec 2026");
    expect(rangeLabel("2025-12-28", "2026-01-05", TODAY)).toBe("28 Dec 2025 – 05 Jan 2026");
  });

  it("rejects reversed, future and over-long ranges", () => {
    expect(validateRange(TODAY, TODAY, TODAY)).toBeNull();
    expect(validateRange("2026-12-10", "2026-12-09", TODAY)).toContain("on or before");
    expect(validateRange("2026-12-10", "2026-12-12", TODAY)).toContain("Future dates");
    expect(validateRange("2024-01-01", TODAY, TODAY)).toContain("731 days");
    expect(validateRange("", TODAY, TODAY)).toBe("Choose both dates.");
  });

  it("derives the current IST wall clock for the sale form", () => {
    expect(nowInBusinessTime(new Date("2026-12-11T18:29:00Z"))).toEqual({
      date: "2026-12-11",
      time: "23:59",
    });
    expect(nowInBusinessTime(new Date("2026-12-11T18:31:00Z"))).toEqual({
      date: "2026-12-12",
      time: "00:01",
    });
  });

  it("converts sale date + time to an aware instant and labels it", () => {
    expect(saleSoldAt("2026-12-08", "14:31")).toBe("2026-12-08T14:31:00+05:30");
    expect(saleSoldAt("2026-02-30", "14:31")).toBeNull();
    expect(saleSoldAt("2026-12-08", "24:00")).toBeNull();
    expect(saleInstant("2026-12-08", "14:31")?.toISOString()).toBe("2026-12-08T09:01:00.000Z");
    expect(formatSaleDateTimeLabel("2026-12-08", "14:31")).toBe("08 Dec 2026, 2:31 PM");
  });

  it("allows at most five minutes of clock skew before calling a sale future", () => {
    const now = new Date("2026-12-08T09:00:00Z"); // 14:30 IST
    expect(isFutureSale("2026-12-08", "14:34", now)).toBe(false);
    expect(isFutureSale("2026-12-08", "14:36", now)).toBe(true);
    expect(isFutureSale("2026-12-07", "14:36", now)).toBe(false);
    expect(isFutureSale("2026-12-09", "10:00", now)).toBe(true);
    expect(isFutureSale("not-a-date", "10:00", now)).toBe(false);
  });
});
