"use client";

import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { initialFor } from "@/lib/format";

export interface SaleProductImageProps {
  src: string | null;
  name: string;
  className?: string;
}

/** Decorative thumbnail; the product name is always repeated beside it. */
export function SaleProductImage({ src, name, className }: SaleProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-bg-subtle text-small font-semibold text-ink-muted",
        className,
      )}
    >
      {showImage && src ? (
        // eslint-disable-next-line @next/next/no-img-element -- public Supabase URLs; keeps remotePatterns out of the config
        <img
          alt=""
          className="size-full object-cover"
          loading="lazy"
          onError={() => setFailedSrc(src)}
          src={src}
        />
      ) : (
        <span>{initialFor(name)}</span>
      )}
    </span>
  );
}

export interface StockInfo {
  label: string;
  tone: BadgeTone;
}

export function stockInfo(quantity: number, threshold: number, active = true): StockInfo {
  if (!active) {
    return { label: "Archived", tone: "slate" };
  }

  if (quantity <= 0) {
    return { label: "Out of stock", tone: "terracotta" };
  }

  if (quantity <= threshold) {
    return { label: "Low stock", tone: "ochre" };
  }

  return { label: "In stock", tone: "sage" };
}

export function StockPill({
  quantity,
  threshold,
  active = true,
}: {
  quantity: number;
  threshold: number;
  active?: boolean;
}) {
  const info = stockInfo(quantity, threshold, active);

  return (
    <Badge dot tone={info.tone}>
      {info.label}
    </Badge>
  );
}
