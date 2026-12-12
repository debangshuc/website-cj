"use client";

import { Ban, Download, Eye, MoreHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SaleListItem } from "../types";

export function saleDetailHref(sale: Pick<SaleListItem, "id">): string {
  return `/sales/${encodeURIComponent(sale.id)}`;
}

export interface SaleRowActionsProps {
  sale: SaleListItem;
  isOwner: boolean;
}

/**
 * Row actions from 08-screens/05-sales.md §5. Both open the detail route with
 * an action intent: the void deep link opens its dialog there, and the receipt
 * deep link focuses the split download button (generation still needs a click).
 */
export function SaleRowActions({ sale, isOwner }: SaleRowActionsProps) {
  const router = useRouter();
  const detailHref = saleDetailHref(sale);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`Actions for ${sale.sale_code}`}
          className="size-11 px-0 md:size-9"
          variant="ghost"
        >
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem
          icon={<Eye aria-hidden="true" className="size-4" />}
          onSelect={() => router.push(detailHref)}
        >
          View details
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={<Download aria-hidden="true" className="size-4" />}
          onSelect={() => router.push(`${detailHref}?action=receipt`)}
        >
          Download receipt
        </DropdownMenuItem>

        {isOwner && sale.status === "completed" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              icon={<Ban aria-hidden="true" className="size-4" />}
              onSelect={() => router.push(`${detailHref}?action=void`)}
              variant="destructive"
            >
              Void sale
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
