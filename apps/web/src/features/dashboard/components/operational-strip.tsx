"use client";

import { Boxes, Package, PackageCheck, PackageX } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { formatCount } from "@/lib/format";
import type { DashboardCounts } from "../view";

interface StripItem {
  label: string;
  value: number;
  href: string;
  icon: typeof Package;
  tone?: string;
}

export function OperationalStrip({ counts }: { counts: DashboardCounts }) {
  const items: StripItem[] = [
    { label: "Products", value: counts.products, href: "/inventory", icon: Package },
    {
      label: "Units in stock",
      value: counts.unitsInStock,
      href: "/inventory?stock=in",
      icon: Boxes,
    },
    {
      label: "Low stock",
      value: counts.lowStock,
      href: "/inventory?stock=low",
      icon: PackageCheck,
      tone: "text-ochre-600",
    },
    {
      label: "Out of stock",
      value: counts.outOfStock,
      href: "/inventory?stock=out",
      icon: PackageX,
      tone: "text-terracotta-600",
    },
  ];

  return (
    <section aria-labelledby="current-inventory-heading">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-1">
          <h2 className="text-h3 text-ink" id="current-inventory-heading">
            Current inventory
          </h2>
          <p className="text-helper text-ink-muted">Not affected by the date range</p>
        </div>

        <ul className="grid grid-cols-2 gap-x-4 gap-y-3 p-5 pt-3 sm:grid-cols-4 xl:gap-x-0 xl:divide-x xl:divide-border">
          {items.map((item) => {
            const Icon = item.icon;

            return (
              <li className="min-w-0 xl:px-5 xl:first:pl-0 xl:last:pr-0" key={item.label}>
                <Link
                  className="group -m-2 flex min-w-0 flex-col gap-1 rounded-md p-2 transition-colors duration-[var(--duration-hover)] hover:bg-sage-50"
                  href={item.href}
                >
                  <span className="flex items-center gap-1.5 text-caption tracking-[0.06em] text-ink-muted uppercase">
                    <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span
                    className={cn(
                      "text-metric-sm text-ink tabular-nums group-hover:text-sage-700",
                      item.tone,
                    )}
                  >
                    {formatCount(item.value)}
                  </span>
                  <span className="text-helper text-ink-muted">Current</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
