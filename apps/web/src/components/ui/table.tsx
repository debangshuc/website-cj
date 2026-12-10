import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface TableProps extends ComponentPropsWithoutRef<"table"> {
  containerClassName?: string;
  /** Visually hidden caption; required for a meaningful data table. */
  caption?: string;
}

export function Table({ className, containerClassName, caption, children, ...props }: TableProps) {
  return (
    <div
      className={cn(
        "relative w-full overflow-x-auto rounded-lg border border-border bg-surface",
        containerClassName,
      )}
    >
      <table className={cn("w-full border-collapse text-left text-body", className)} {...props}>
        {caption ? <TableCaption>{caption}</TableCaption> : null}
        {children}
      </table>
    </div>
  );
}

export function TableCaption({ className, ...props }: ComponentPropsWithoutRef<"caption">) {
  return <caption className={cn("sr-only", className)} {...props} />;
}

export function TableHeader({ className, ...props }: ComponentPropsWithoutRef<"thead">) {
  return (
    <thead
      className={cn(
        "sticky top-0 z-10 border-b border-border-strong bg-surface text-ink-muted",
        className,
      )}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: ComponentPropsWithoutRef<"tbody">) {
  return <tbody className={cn("divide-y divide-border", className)} {...props} />;
}

export type SortDirection = "ascending" | "descending" | "none";

export interface TableHeadProps extends Omit<ComponentPropsWithoutRef<"th">, "onClick"> {
  sort?: SortDirection;
  onSort?: () => void;
  numeric?: boolean;
}

export function TableHead({
  sort,
  onSort,
  numeric = false,
  className,
  children,
  scope = "col",
  ...props
}: TableHeadProps) {
  const SortIcon = sort === "ascending" ? ArrowUp : sort === "descending" ? ArrowDown : ArrowUpDown;

  return (
    <th
      aria-sort={sort}
      className={cn(
        "h-[var(--table-header-height)] px-4 text-caption font-semibold tracking-[0.06em] whitespace-nowrap uppercase",
        numeric && "text-right",
        className,
      )}
      scope={scope}
      {...props}
    >
      {onSort ? (
        <button
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-sm uppercase",
            numeric && "justify-end",
          )}
          onClick={onSort}
          type="button"
        >
          {children}
          <SortIcon aria-hidden="true" className="size-3.5 text-ink-subtle" />
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export interface TableRowProps extends ComponentPropsWithoutRef<"tr"> {
  selected?: boolean;
}

export function TableRow({ className, selected, ...props }: TableRowProps) {
  return (
    <tr
      className={cn(
        "h-[var(--table-row-height)] transition-colors duration-[var(--duration-hover)] hover:bg-table-row-hover data-[state=selected]:bg-sage-50",
        className,
      )}
      data-state={selected ? "selected" : undefined}
      {...props}
    />
  );
}

export interface TableCellProps extends ComponentPropsWithoutRef<"td"> {
  numeric?: boolean;
}

export function TableCell({ numeric = false, className, ...props }: TableCellProps) {
  return (
    <td
      className={cn(
        "px-4 align-middle text-body text-ink",
        numeric && "text-right tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

export interface TableEmptyProps {
  colSpan: number;
  children: ReactNode;
}

/** Replaces the table body while keeping the header visible. */
export function TableEmpty({ colSpan, children }: TableEmptyProps) {
  return (
    <tr>
      <td className="p-0" colSpan={colSpan}>
        {children}
      </td>
    </tr>
  );
}
