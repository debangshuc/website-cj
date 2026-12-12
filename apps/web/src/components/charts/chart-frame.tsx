import { ChartColumn } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Skeleton } from "@/components/ui/skeleton";

export interface ChartFrameProps {
  title: string;
  /** Section cards normally sit under the page h1, so they default to h3. */
  headingLevel?: 2 | 3;
  description?: string;
  /** Plain-text summary of the insight; required as the chart's text alternative. */
  summary?: string;
  actions?: ReactNode;
  legend?: ReactNode;
  loading?: boolean;
  empty?: boolean;
  emptyMessage?: string;
  /** Chart drawing height in pixels. */
  height?: number;
  children?: ReactNode;
  className?: string;
}

export function ChartFrame({
  title,
  headingLevel = 3,
  description,
  summary,
  actions,
  legend,
  loading = false,
  empty = false,
  emptyMessage = "No data for this period",
  height = 240,
  children,
  className,
}: ChartFrameProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <figure
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Heading className="text-h3 text-ink">{title}</Heading>
          {description ? <p className="text-small text-ink-muted">{description}</p> : null}
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </div>

      <div className="min-w-0">
        {loading ? (
          <ChartLoadingState height={height} />
        ) : empty ? (
          <ChartEmptyState height={height} message={emptyMessage} />
        ) : (
          children
        )}
      </div>

      {legend ? <div>{legend}</div> : null}

      {summary ? <figcaption className="text-small text-ink-muted">{summary}</figcaption> : null}
    </figure>
  );
}

export interface ChartEmptyStateProps {
  message?: string;
  height?: number;
}

export function ChartEmptyState({
  message = "No data for this period",
  height = 240,
}: ChartEmptyStateProps) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-md bg-bg-subtle px-4 text-center"
      style={{ height }}
    >
      <ChartColumn aria-hidden="true" className="size-6 text-ink-subtle" />
      <p className="text-small text-ink-muted">{message}</p>
    </div>
  );
}

export interface ChartLoadingStateProps {
  height?: number;
}

export function ChartLoadingState({ height = 240 }: ChartLoadingStateProps) {
  return (
    <div
      aria-busy="true"
      className="flex flex-col justify-end gap-3 rounded-md bg-bg-subtle p-4"
      role="status"
      style={{ height }}
    >
      <span className="sr-only">Loading chart</span>
      <Skeleton className="h-1/2 w-full" />
      <Skeleton className="h-1/3 w-3/4" />
    </div>
  );
}
