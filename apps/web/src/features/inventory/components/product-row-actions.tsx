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
 * Row actions from 08-screens/03-inventory.md §6. View, edit, archive and
 * restore are live; restock and adjust stay disabled until FE-INV-03. Archive
 * and restore open their dialog on the detail route so the blocked-with-stock
 * explanation lives in one place.
 */
export function ProductRowActions({ product, role }: ProductRowActionsProps) {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const isOwner = role === "owner";
  const detailHref = `/inventory/${encodeURIComponent(product.id)}`;
  const editHref = `${detailHref}/edit`;
  const archived = !product.is_active;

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

        {isOwner && !archived ? (
          <>
            <DropdownMenuItem
              icon={<Pencil aria-hidden="true" className="size-4" />}
              onSelect={() => router.push(editHref)}
            >
              Edit product
            </DropdownMenuItem>
            <DropdownMenuItem disabled icon={<PackagePlus aria-hidden="true" className="size-4" />}>
              Restock
              <SoonLabel />
            </DropdownMenuItem>
          </>
        ) : null}

        {!archived || product.stock_quantity > 0 ? (
          <DropdownMenuItem
            disabled
            icon={<SlidersHorizontal aria-hidden="true" className="size-4" />}
          >
            Adjust stock
            <SoonLabel />
          </DropdownMenuItem>
        ) : null}

        {isOwner ? (
          <>
            <DropdownMenuSeparator />
            {archived ? (
              <DropdownMenuItem
                icon={<RotateCcw aria-hidden="true" className="size-4" />}
                onSelect={() => router.push(`${detailHref}?action=restore`)}
              >
                Restore
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                icon={<Archive aria-hidden="true" className="size-4" />}
                onSelect={() => router.push(`${detailHref}?action=archive`)}
                variant="destructive"
              >
                Archive
              </DropdownMenuItem>
            )}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
