import { describe, expect, it } from "vitest";
import {
  addDays,
  daysInclusive,
  detectDatePreset,
  formatRangeLabel,
  istToday,
  presetRange,
  serverGranularity,
  validateRange,
} from "./dates";

describe("dashboard business dates", () => {
  it("resolves today in Asia/Kolkata across the UTC boundary", () => {
    expect(istToday(new Date("2026-12-08T18:29:59Z"))).toBe("2026-12-08");
    expect(istToday(new Date("2026-12-08T18:30:00Z"))).toBe("2026-12-09");
  });

  it("builds inclusive IST presets", () => {
    expect(presetRange("today", "2026-12-08")).toEqual({
      from: "2026-12-08",
      to: "2026-12-08",
    });
    expect(presetRange("last7", "2026-12-08")).toEqual({
      from: "2026-12-02",
      to: "2026-12-08",
    });
    expect(presetRange("last30", "2026-12-08")).toEqual({
      from: "2026-11-09",
      to: "2026-12-08",
    });
    expect(presetRange("this_month", "2026-12-08")).toEqual({
      from: "2026-12-01",
      to: "2026-12-08",
    });
    expect(presetRange("last_month", "2026-12-08")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    });
  });

  it("counts days inclusively and detects presets", () => {
    expect(daysInclusive("2026-12-02", "2026-12-08")).toBe(7);
    expect(detectDatePreset("2026-11-09", "2026-12-08", "2026-12-08")).toBe("last30");
    expect(detectDatePreset("2026-11-10", "2026-12-08", "2026-12-08")).toBeNull();
  });

  it("validates order, future dates and the 731-day maximum", () => {
    expect(validateRange("2026-12-08", "2026-12-08", "2026-12-08")).toBeNull();
    expect(validateRange("2026-12-09", "2026-12-08", "2026-12-10")).toBe(
      "The start date must be on or before the end date.",
    );
    expect(validateRange("2026-12-08", "2026-12-09", "2026-12-08")).toBe(
      "Future dates aren't available.",
    );
    expect(validateRange("", "2026-12-08", "2026-12-08")).toBe("Choose both dates.");
    expect(validateRange(addDays("2026-12-08", -731), "2026-12-08", "2026-12-08")).toBe(
      "Choose a range of 731 days or fewer.",
    );
    expect(validateRange(addDays("2026-12-08", -730), "2026-12-08", "2026-12-08")).toBeNull();
  });

  it("labels ranges without leading zeros", () => {
    expect(formatRangeLabel("2026-11-09", "2026-12-08")).toBe("9 Nov – 8 Dec 2026");
    expect(formatRangeLabel("2026-12-08", "2026-12-08")).toBe("8 Dec 2026");
    expect(formatRangeLabel("2025-12-28", "2026-01-05")).toBe("28 Dec 2025 – 5 Jan 2026");
  });

  it("mirrors the API auto granularity", () => {
    expect(serverGranularity("2026-12-01", "2026-12-31")).toBe("day");
    expect(serverGranularity("2026-12-01", "2027-01-01")).toBe("week");
    expect(serverGranularity("2026-09-01", "2026-12-29")).toBe("week");
    expect(serverGranularity("2026-09-01", "2026-12-30")).toBe("month");
  });
});
