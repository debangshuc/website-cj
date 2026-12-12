"use client";

import {
  Boxes,
  IndianRupee,
  Package,
  PackageCheck,
  PackageX,
  Percent,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { KpiCard } from "@/components/ui/kpi-card";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { formatCount, formatPaise } from "@/lib/format";
import { formatCompactInr, formatMarginPct } from "../format";
import type { DashboardView } from "../view";

function MoneyValue({ paise, className }: { paise: number; className?: string }) {
  const full = formatPaise(paise);
  const compact = formatCompactInr(paise);

  if (compact === full) {
    return <span className={className}>{full}</span>;
  }

  return (
    <Tooltip content={full}>
      <span
        className={cn(
          "cursor-help underline decoration-ink-subtle decoration-dotted underline-offset-4",
          className,
        )}
        tabIndex={0}
      >
        {compact}
      </span>
    </Tooltip>
  );
}

export interface KpiRowProps {
  view: DashboardView;
  isOwner: boolean;
}

/**
 * Owner financial metrics or the Staff operational counts. The Staff variant
 * doubles as the current-inventory strip so the same numbers are not repeated
 * twice on one screen (08-screens/02 §5, §10).
 */
export function KpiRow({ view, isOwner }: KpiRowProps) {
  const { money, counts } = view;

  if (!isOwner || !money) {
    return (
      <section aria-labelledby="kpi-heading" data-testid="staff-kpis">
        <h2 className="sr-only" id="kpi-heading">
          Inventory and sales overview
        </h2>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            context="Current inventory"
            icon={<Package className="size-4" />}
            label="Products"
            showDelta={false}
            value={formatCount(counts.products)}
            variant="count"
          />
          <KpiCard
            context="Current inventory"
            icon={<Boxes className="size-4" />}
            label="Units in stock"
            showDelta={false}
            value={formatCount(counts.unitsInStock)}
            variant="count"
          />
          <KpiCard
            context="At or below threshold"
            icon={<PackageCheck className="size-4" />}
            label="Low stock"
            showDelta={false}
            value={<span className="text-ochre-600">{formatCount(counts.lowStock)}</span>}
            variant="count"
          />
          <KpiCard
            context="Current inventory"
            icon={<PackageX className="size-4" />}
            label="Out of stock"
            showDelta={false}
            value={<span className="text-terracotta-600">{formatCount(counts.outOfStock)}</span>}
            variant="count"
          />
        </div>
      </section>
    );
  }

  const marginMissing = money.revenuePaise === 0;
  const belowCost = money.grossProfitPaise < 0;

  return (
    <section aria-labelledby="kpi-heading" data-testid="owner-kpis">
      <h2 className="sr-only" id="kpi-heading">
        Period performance
      </h2>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          context={`COGS ${formatPaise(money.cogsPaise)}`}
          delta={money.revenueDelta}
          icon={<IndianRupee className="size-4" />}
          label="Revenue"
          value={<MoneyValue paise={money.revenuePaise} />}
        />
        <KpiCard
          context={
            marginMissing
              ? "Margin unavailable"
              : belowCost
                ? `Below cost · margin ${formatMarginPct(money.grossMarginPct)}`
                : `Gross margin ${formatMarginPct(money.grossMarginPct)}`
          }
          delta={money.profitDelta}
          deltaTone={belowCost ? "negative" : "auto"}
          icon={<TrendingUp className="size-4" />}
          label="Gross profit"
          value={
            <span className={belowCost ? "text-terracotta-600" : undefined}>
              {formatPaise(money.grossProfitPaise)}
            </span>
          }
        />
        <KpiCard
          context={marginMissing ? "No sales in this period" : "Gross profit on this range"}
          icon={<Percent className="size-4" />}
          label="Gross margin"
          showDelta={false}
          value={
            <span className={belowCost ? "text-terracotta-600" : undefined}>
              {marginMissing ? "—" : formatMarginPct(money.grossMarginPct)}
            </span>
          }
        />
        <Link className="group min-w-0 rounded-lg focus-visible:outline-offset-4" href="/inventory">
          <KpiCard
            className="h-full transition-shadow duration-[var(--duration-hover)] group-hover:shadow-neu"
            context="At current purchase cost"
            icon={<Boxes className="size-4" />}
            label="Inventory value (current)"
            showDelta={false}
            value={<MoneyValue paise={money.inventoryValuePaise} />}
          />
        </Link>
      </div>
    </section>
  );
}
