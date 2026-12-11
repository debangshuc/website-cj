"use client";

import {
  Archive,
  Eye,
  MoreHorizontal,
  PackagePlus,
  Pencil,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UserRole } from "@/features/auth/types";
import type { Product } from "../types";

function SoonLabel() {
  return <span className="ml-auto text-helper font-normal text-ink-subtle">Soon</span>;
}

export interface ProductRowActionsProps {
  product: Product;
  role: UserRole;
}

/**
 * Row actions that belong to FE-INV-02/FE-INV-03 are present but disabled with
 * explicit labels so the list does not pretend those flows exist yet.
 */
export function ProductRowActions({ product, role }: ProductRowActionsProps) {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const isOwner = role === "owner";
  const detailHref = `/inventory/${encodeURIComponent(product.id)}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`Actions for ${product.name}`}
          className="size-11 px-0 md:size-9"
          ref={triggerRef}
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

        {isOwner ? (
          <>
            <DropdownMenuItem disabled icon={<Pencil aria-hidden="true" className="size-4" />}>
              Edit product
              <SoonLabel />
            </DropdownMenuItem>
            <DropdownMenuItem disabled icon={<PackagePlus aria-hidden="true" className="size-4" />}>
              Restock
              <SoonLabel />
            </DropdownMenuItem>
          </>
        ) : null}

        <DropdownMenuItem
          disabled
          icon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
        >
          Adjust stock
          <SoonLabel />
        </DropdownMenuItem>

        {isOwner ? (
          <>
            <DropdownMenuSeparator />
            {product.is_active ? (
              <DropdownMenuItem
                disabled
                icon={<Archive aria-hidden="true" className="size-4" />}
                title={
                  product.stock_quantity > 0
                    ? "Set stock to zero before archiving"
                    : "Archiving arrives in a later ticket"
                }
                variant="destructive"
              >
                Archive
                <SoonLabel />
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled icon={<RotateCcw aria-hidden="true" className="size-4" />}>
                Restore
                <SoonLabel />
              </DropdownMenuItem>
            )}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
