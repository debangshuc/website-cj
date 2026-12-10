"use client";

import { useEffect, useState } from "react";
import { chartColors } from "@/styles/chart-colors";

type ChartColors = typeof chartColors;
type ResolvedChartColors = { [Key in keyof ChartColors]: string };

function resolveChartColors(): ResolvedChartColors {
  const root = getComputedStyle(document.documentElement);
  const next = { ...chartColors } as ResolvedChartColors;

  for (const key of Object.keys(chartColors) as (keyof ChartColors)[]) {
    const reference = chartColors[key];
    const variable = reference.startsWith("var(") ? reference.slice(4, -1) : null;
    const resolved = variable ? root.getPropertyValue(variable).trim() : "";
    if (resolved) {
      (next as Record<string, string>)[key] = resolved;
    }
  }

  return next;
}

/**
 * Resolves token references to computed colour values once mounted. Recharts
 * writes colours as SVG presentation attributes, where `var()` support is
 * inconsistent across browsers; this keeps the source of truth in tokens.css.
 */
export function useResolvedChartColors(): ResolvedChartColors {
  const [colors, setColors] = useState<ResolvedChartColors>(chartColors);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setColors(resolveChartColors()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return colors;
}
