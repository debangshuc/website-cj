/**
 * Chart series colours, resolved from design tokens.
 *
 * Recharts expects concrete colour strings. These reference the CSS variables
 * declared in `src/styles/tokens.css` so no literal colour enters component
 * code. Do not add hex values here.
 */
export const chartColors = {
  revenue: "var(--chart-revenue)",
  profit: "var(--chart-profit)",
  units: "var(--chart-units)",
  categoryA: "var(--chart-category-a)",
  categoryB: "var(--chart-category-b)",
  categoryC: "var(--chart-category-c)",
  categoryD: "var(--chart-category-d)",
  categoryE: "var(--chart-category-e)",
  categoryF: "var(--chart-category-f)",
  grid: "var(--chart-grid)",
  axis: "var(--chart-axis)",
} as const;

export type ChartColorKey = keyof typeof chartColors;
