"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { initialFor } from "@/lib/format";

export interface ProductThumbnailProps {
  src: string | null;
  name: string;
  className?: string;
}

/**
 * 36 px product thumbnail with a neutral initial placeholder. The image is
 * decorative because the product name is repeated beside it (§12).
 */
export function ProductThumbnail({ src, name, className }: ProductThumbnailProps) {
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
