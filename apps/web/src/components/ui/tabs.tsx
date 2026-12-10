"use client";

import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";

export const Tabs = TabsPrimitive.Root;

export interface TabsListProps extends ComponentPropsWithoutRef<typeof TabsPrimitive.List> {
  variant?: "underline" | "vertical";
}

export function TabsList({ variant = "underline", className, ...props }: TabsListProps) {
  return (
    <TabsPrimitive.List
      className={cn(
        variant === "underline"
          ? "flex w-full items-end gap-1 overflow-x-auto border-b border-border"
          : "flex w-full flex-col gap-1 border-r border-border pr-2",
        className,
      )}
      {...props}
    />
  );
}

export interface TabsTriggerProps extends ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> {
  variant?: "underline" | "vertical";
}

export function TabsTrigger({ variant = "underline", className, ...props }: TabsTriggerProps) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "shrink-0 cursor-pointer text-body font-semibold whitespace-nowrap transition-colors duration-[var(--duration-hover)]",
        variant === "underline"
          ? "-mb-px border-b-2 border-transparent px-3 py-2.5 text-ink-muted hover:text-ink data-[state=active]:border-sage-600 data-[state=active]:text-ink"
          : "rounded-md px-3 py-2 text-left text-ink-muted hover:bg-sage-50 hover:text-ink data-[state=active]:bg-sage-50 data-[state=active]:text-sage-700",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("pt-4", className)} {...props} />;
}
