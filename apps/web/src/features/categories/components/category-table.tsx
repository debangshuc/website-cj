"use client";

import { MoreHorizontal, Pencil, PowerOff, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Category } from "../types";

function inventoryHref(category: Category): string {
  return `/inventory?category=${encodeURIComponent(category.id)}`;
}

function productNoun(count: number): string {
  return count === 1 ? "product" : "products";
}

function ProductCountLink({ category }: { category: Category }) {
  return (
    <Link
      aria-label={`View ${category.product_count} ${productNoun(category.product_count)} in ${category.name}`}
      className="text-small font-semibold text-sage-700 tabular-nums underline-offset-4 hover:underline"
      href={inventoryHref(category)}
    >
      {category.product_count}
    </Link>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return active ? <Badge tone="sage">Active</Badge> : <Badge tone="slate">Inactive</Badge>;
}

interface RowActionsProps {
  category: Category;
  onEdit: (category: Category, trigger: HTMLButtonElement | null) => void;
  onDeactivate: (category: Category, trigger: HTMLButtonElement | null) => void;
  onReactivate: (category: Category, trigger: HTMLButtonElement | null) => void;
  disabled?: boolean;
}

function RowActions({
  category,
  onEdit,
  onDeactivate,
  onReactivate,
  disabled = false,
}: RowActionsProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`Actions for ${category.name}`}
          className="size-10 px-0"
          disabled={disabled}
          ref={triggerRef}
          variant="ghost"
        >
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem
          icon={<Pencil aria-hidden="true" className="size-4" />}
          onSelect={() => onEdit(category, triggerRef.current)}
        >
          Edit
        </DropdownMenuItem>
        {category.is_active ? (
          <DropdownMenuItem
            icon={<PowerOff aria-hidden="true" className="size-4" />}
            onSelect={() => onDeactivate(category, triggerRef.current)}
            variant="destructive"
          >
            Deactivate
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            icon={<RotateCcw aria-hidden="true" className="size-4" />}
            onSelect={() => onReactivate(category, triggerRef.current)}
          >
            Reactivate
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface CategoryTableProps {
  categories: Category[];
  onEdit: (category: Category, trigger: HTMLButtonElement | null) => void;
  onDeactivate: (category: Category, trigger: HTMLButtonElement | null) => void;
  onReactivate: (category: Category, trigger: HTMLButtonElement | null) => void;
  actionsDisabled?: boolean;
}

export function CategoryTable({
  categories,
  onEdit,
  onDeactivate,
  onReactivate,
  actionsDisabled = false,
}: CategoryTableProps) {
  return (
    <>
      <div className="hidden min-w-0 md:block" data-testid="categories-table-view">
        <Table caption="Categories">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="w-28">Products</TableHead>
              <TableHead className="w-28">Status</TableHead>
              <TableHead className="w-16 text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {categories.map((category) => (
              <TableRow
                className={category.is_active ? undefined : "bg-bg-subtle/40 text-ink-muted"}
                key={category.id}
              >
                <TableCell>
                  <span className="text-body-strong break-words">{category.name}</span>
                </TableCell>
                <TableCell>
                  <span className="line-clamp-1 max-w-[28rem] text-small text-ink-muted">
                    {category.description ?? "No description"}
                  </span>
                </TableCell>
                <TableCell>
                  <ProductCountLink category={category} />
                </TableCell>
                <TableCell>
                  <StatusBadge active={category.is_active} />
                </TableCell>
                <TableCell className="text-right">
                  <RowActions
                    category={category}
                    disabled={actionsDisabled}
                    onDeactivate={onDeactivate}
                    onEdit={onEdit}
                    onReactivate={onReactivate}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="flex min-w-0 flex-col gap-3 md:hidden" data-testid="categories-card-view">
        {categories.map((category) => (
          <li key={category.id}>
            <Card
              className={
                category.is_active
                  ? "p-4"
                  : "border-border-strong/60 bg-bg-subtle/40 p-4 text-ink-muted"
              }
            >
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-body-strong break-words text-ink">{category.name}</p>
                  <p className="line-clamp-2 text-small text-ink-muted">
                    {category.description ?? "No description"}
                  </p>
                </div>
                <RowActions
                  category={category}
                  disabled={actionsDisabled}
                  onDeactivate={onDeactivate}
                  onEdit={onEdit}
                  onReactivate={onReactivate}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <StatusBadge active={category.is_active} />
                <span className="flex items-baseline gap-1.5 text-small text-ink-muted">
                  <span>Active products</span>
                  <ProductCountLink category={category} />
                </span>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
