import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "sage" | "ochre" | "terracotta" | "slate";

const tones: Record<BadgeTone, string> = {
  sage: "bg-sage-100 text-sage-700",
  ochre: "bg-ochre-100 text-ochre-700",
  terracotta: "bg-terracotta-100 text-terracotta-600",
  slate: "bg-slate-100 text-slate-600",
};

export interface BadgeProps extends ComponentPropsWithoutRef<"span"> {
  tone?: BadgeTone;
  dot?: boolean;
}

export function Badge({ tone = "sage", dot = false, className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-helper font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
      {...props}
    >
      {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}
