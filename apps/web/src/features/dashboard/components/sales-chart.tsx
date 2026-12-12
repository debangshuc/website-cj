"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartEmptyState,
  ChartFrame,
  ChartLegend,
  ChartTooltip,
  chartAxisProps,
  chartGridProps,
} from "@/components/charts";
import { useResolvedChartColors } from "@/components/charts/use-chart-colors";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatCount, formatPaise } from "@/lib/format";
import {
  allowedGranularities,
  bucketLabel,
  rollUpTrend,
  summariseChart,
  type ChartBucket,
} from "../chart-data";
import { formatInrAxis, formatMarginPct } from "../format";
import type { ChartGranularity, GranularityChoice } from "../types";
import type { DashboardView } from "../view";

interface ChartDatum extends ChartBucket {
  label: string;
  fullLabel: string;
}

function toChartData(buckets: ChartBucket[], granularity: ChartGranularity): ChartDatum[] {
  return buckets.map((bucket) => {
    const labels = bucketLabel(bucket.bucket, granularity);
    return { ...bucket, label: labels.short, fullLabel: labels.full };
  });
}

interface ChartTooltipBodyProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: ChartDatum }>;
  isOwner: boolean;
}

function ChartTooltipBody({ active, payload, isOwner }: ChartTooltipBodyProps) {
  const datum = payload?.[0]?.payload;

  if (!active || !datum) {
    return null;
  }

  const rows: Array<{ label: string; value: string }> = isOwner
    ? [
        { label: "Revenue", value: formatPaise(datum.revenuePaise) },
        { label: "Gross profit", value: formatPaise(datum.profitPaise) },
        {
          label: "Margin",
          value:
            datum.revenuePaise > 0
              ? formatMarginPct((datum.profitPaise / datum.revenuePaise) * 100)
              : "—",
        },
        { label: "Sales", value: formatCount(datum.salesCount) },
      ]
    : [
        { label: "Units sold", value: formatCount(datum.unitsSold) },
        { label: "Sales", value: formatCount(datum.salesCount) },
      ];

  return (
    <div className="min-w-44 rounded-md border border-border bg-surface p-3 text-small shadow-dialog">
      <p className="mb-1.5 font-semibold text-ink">{datum.fullLabel}</p>
      <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1">
        {rows.map((row) => (
          <div className="contents" key={row.label}>
            <dt className="text-ink-muted">{row.label}</dt>
            <dd className="text-right font-semibold text-ink tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

interface GranularityControlProps {
  server: ChartGranularity;
  value: GranularityChoice;
  onChange: (value: GranularityChoice) => void;
}

function GranularityControl({ server, value, onChange }: GranularityControlProps) {
  const allowed = allowedGranularities(server);
  const selected = value === "auto" || allowed.includes(value) ? value : "auto";
  const options: Array<{ value: GranularityChoice; label: string }> = [
    { value: "auto", label: "Auto" },
    { value: "day", label: "Day" },
    { value: "week", label: "Week" },
    { value: "month", label: "Month" },
  ];

  return (
    <div
      aria-label="Chart granularity"
      className="flex flex-wrap items-center gap-1 rounded-full border border-border bg-surface p-1"
      role="group"
    >
      {options.map((option) => {
        const disabled = option.value !== "auto" && !allowed.includes(option.value);

        return (
          <button
            aria-pressed={selected === option.value}
            className={cn(
              "h-8 cursor-pointer rounded-full px-2.5 text-helper font-semibold transition-colors duration-[var(--duration-hover)]",
              selected === option.value
                ? "bg-sage-600 text-white"
                : "text-ink-muted hover:bg-sage-50 hover:text-ink",
              disabled && "cursor-not-allowed opacity-40 hover:bg-transparent hover:text-ink-muted",
            )}
            disabled={disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            title={
              disabled
                ? `This range uses ${server} buckets, so ${option.label.toLowerCase()} totals aren't available.`
                : option.value === "auto"
                  ? `Automatic (${server})`
                  : undefined
            }
            type="button"
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function SingleBucketSummary({ bucket, isOwner }: { bucket: ChartDatum; isOwner: boolean }) {
  const margin = bucket.revenuePaise > 0 ? (bucket.profitPaise / bucket.revenuePaise) * 100 : null;

  const metrics: Array<{ label: string; value: ReactNode }> = isOwner
    ? [
        { label: "Revenue", value: formatPaise(bucket.revenuePaise) },
        { label: "Gross profit", value: formatPaise(bucket.profitPaise) },
        { label: "Margin", value: formatMarginPct(margin) },
        { label: "Sales", value: formatCount(bucket.salesCount) },
      ]
    : [
        { label: "Units sold", value: formatCount(bucket.unitsSold) },
        { label: "Sales", value: formatCount(bucket.salesCount) },
      ];

  return (
    <div className="flex flex-col gap-4 rounded-md bg-bg-subtle p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Selected period</p>
        <p className="text-h3 text-ink">{bucket.fullLabel}</p>
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {metrics.map((metric) => (
          <div className="min-w-0" key={metric.label}>
            <dt className="text-helper text-ink-muted">{metric.label}</dt>
            <dd className="text-body-strong text-ink tabular-nums">{metric.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ChartDataTable({ data, isOwner }: { data: ChartDatum[]; isOwner: boolean }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{isOwner ? "Sales performance data" : "Units sold data"}</caption>
        <thead>
          <tr>
            <th scope="col">Bucket</th>
            {isOwner ? <th scope="col">Revenue</th> : null}
            {isOwner ? <th scope="col">Gross profit</th> : null}
            <th scope="col">Units sold</th>
            <th scope="col">Sales</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.bucket}>
              <th scope="row">{row.fullLabel}</th>
              {isOwner ? <td>{formatPaise(row.revenuePaise)}</td> : null}
              {isOwner ? <td>{formatPaise(row.profitPaise)}</td> : null}
              <td>{formatCount(row.unitsSold)}</td>
              <td>{formatCount(row.salesCount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface SalesChartProps {
  view: DashboardView;
  isOwner: boolean;
  rangeLabel: string;
  server: ChartGranularity;
  granularity: GranularityChoice;
  canClearDates: boolean;
  onGranularityChange: (value: GranularityChoice) => void;
  onClearDates: () => void;
}

/** Owner revenue/profit area chart or Staff units bar chart (08-screens/02 §6). */
export function SalesChart({
  view,
  isOwner,
  rangeLabel,
  server,
  granularity,
  canClearDates,
  onGranularityChange,
  onClearDates,
}: SalesChartProps) {
  const colors = useResolvedChartColors();
  const allowed = allowedGranularities(server);
  const selected = granularity === "auto" || allowed.includes(granularity) ? granularity : "auto";
  const effective = selected === "auto" ? server : selected;
  const buckets = rollUpTrend(view.trend, effective);
  const chartData = toChartData(buckets, effective);
  const hasSales = view.counts.salesCount > 0;
  const hasProducts = view.counts.products > 0;
  const hasSeries = chartData.length > 0;
  const summary =
    hasSales && hasSeries ? summariseChart(buckets, isOwner) : "No sales in this period.";

  const actions = (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <ChartLegend
        items={
          isOwner
            ? [
                { color: colors.revenue, label: "Revenue" },
                { color: colors.profit, label: "Gross profit" },
              ]
            : [{ color: colors.units, label: "Units sold" }]
        }
      />
      <GranularityControl onChange={onGranularityChange} server={server} value={granularity} />
    </div>
  );

  return (
    <ChartFrame
      actions={actions}
      description={rangeLabel}
      headingLevel={2}
      summary={summary}
      title={isOwner ? "Sales performance" : "Units sold"}
    >
      {!hasSales || !hasSeries ? (
        <div className="flex flex-col gap-4">
          <ChartEmptyState
            height={220}
            message={hasProducts ? "No sales in this period" : "No products yet"}
          />
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hasProducts ? (
              <Button asChild size="sm">
                <Link href="/sales/new">Record a sale</Link>
              </Button>
            ) : isOwner ? (
              <Button asChild size="sm">
                <Link href="/inventory/new">Add your first product</Link>
              </Button>
            ) : null}
            {hasProducts && canClearDates ? (
              <Button onClick={onClearDates} size="sm" variant="secondary">
                Clear dates
              </Button>
            ) : null}
          </div>
        </div>
      ) : chartData.length === 1 ? (
        <SingleBucketSummary bucket={chartData[0]} isOwner={isOwner} />
      ) : (
        <div className="h-[220px] w-full sm:h-[280px] xl:h-[300px]">
          <ResponsiveContainer height="100%" width="100%">
            {isOwner ? (
              <AreaChart data={chartData} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid {...chartGridProps} />
                <XAxis
                  {...chartAxisProps}
                  dataKey="label"
                  interval="preserveStartEnd"
                  minTickGap={20}
                  tickMargin={8}
                />
                <YAxis {...chartAxisProps} tickFormatter={formatInrAxis} width={56} />
                <ChartTooltip content={<ChartTooltipBody isOwner />} />
                <Area
                  dataKey="revenuePaise"
                  fill={colors.revenue}
                  fillOpacity={0.12}
                  isAnimationActive={false}
                  name="Revenue"
                  stroke={colors.revenue}
                  strokeWidth={2}
                  type="monotone"
                />
                <Line
                  dataKey="profitPaise"
                  dot={false}
                  isAnimationActive={false}
                  name="Gross profit"
                  stroke={colors.profit}
                  strokeWidth={2}
                  type="monotone"
                />
              </AreaChart>
            ) : (
              <BarChart data={chartData} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid {...chartGridProps} />
                <XAxis
                  {...chartAxisProps}
                  dataKey="label"
                  interval="preserveStartEnd"
                  minTickGap={20}
                  tickMargin={8}
                />
                <YAxis
                  {...chartAxisProps}
                  allowDecimals={false}
                  tickFormatter={(value: number) => formatCount(value)}
                  width={44}
                />
                <ChartTooltip content={<ChartTooltipBody isOwner={false} />} />
                <Bar
                  dataKey="unitsSold"
                  fill={colors.units}
                  isAnimationActive={false}
                  name="Units sold"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}

      {hasSales ? <ChartDataTable data={chartData} isOwner={isOwner} /> : null}
    </ChartFrame>
  );
}
