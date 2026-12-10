import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";

export interface SkeletonProps extends ComponentPropsWithoutRef<"div"> {
  /** Text lines need a slightly shorter rhythm than blocks. */
  shape?: "block" | "text" | "circle";
}

export function Skeleton({ shape = "block", className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "ds-skeleton",
        shape === "circle" && "rounded-full",
        shape === "text" && "h-[0.875rem] rounded-sm",
        shape === "block" && "rounded-md",
        className,
      )}
      {...props}
    />
  );
}

export interface SkeletonTextProps {
  lines?: number;
  className?: string;
}

export function SkeletonText({ lines = 3, className }: SkeletonTextProps) {
  return (
    <div aria-hidden="true" className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton className={index === lines - 1 ? "w-2/3" : "w-full"} key={index} shape="text" />
      ))}
    </div>
  );
}

export interface TableSkeletonProps {
  rows?: number;
  columns: number;
}

/** At most six rows, matching the table body rhythm. */
export function TableSkeleton({ rows = 4, columns }: TableSkeletonProps) {
  const rowCount = Math.min(rows, 6);

  return (
    <div aria-hidden="true" className="flex flex-col">
      {Array.from({ length: rowCount }, (_, rowIndex) => (
        <div
          className="grid h-[var(--table-row-height)] items-center gap-4 border-b border-border px-4 last:border-b-0"
          key={rowIndex}
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, columnIndex) => (
            <Skeleton className={columnIndex === 0 ? "w-3/4" : "w-1/2"} key={columnIndex} />
          ))}
        </div>
      ))}
    </div>
  );
}
