"use client";

import { Tooltip as RechartsTooltip } from "recharts";
import type { ComponentProps } from "react";
import { chartColors } from "@/styles/chart-colors";
import { ChartTooltipContent } from "./chart-legend";

/**
 * Recharts tooltip with the design-system surface shell. Pass a different
 * `content` only when a chart needs a bespoke body.
 */
export function ChartTooltip(props: ComponentProps<typeof RechartsTooltip>) {
  return (
    <RechartsTooltip
      content={<ChartTooltipContent />}
      cursor={{ stroke: chartColors.grid, strokeWidth: 1 }}
      wrapperStyle={{ outline: "none", zIndex: 20 }}
      {...props}
    />
  );
}

export const chartAxisProps = {
  axisLine: false,
  tickLine: false,
  tick: { fill: chartColors.axis, fontSize: 11 },
} as const;

export const chartGridProps = {
  stroke: chartColors.grid,
  strokeDasharray: "3 3",
  vertical: false,
} as const;
