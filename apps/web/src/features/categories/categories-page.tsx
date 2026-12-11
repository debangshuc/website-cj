"use client";

import { CircleAlert, CircleCheck, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Toast,
  ToastClose,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  type ToastTone,
} from "@/components/ui/toast";
import { useAuth } from "@/features/auth/use-auth";
import { messageForError } from "./errors";
import { useCategories, useReactivateCategory } from "./hooks";
import type { Category } from "./types";
import { CategoryFormDialog } from "./components/category-form-dialog";
import { CategoryTable } from "./components/category-table";
import {
  CategoriesEmptyState,
  CategoriesErrorState,
  CategoriesLoadingState,
} from "./components/category-states";
import { DeactivateCategoryDialog } from "./components/deactivate-category-dialog";

type FormTarget = { mode: "create" } | { mode: "edit"; category: Category };

interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

function sortCategories(categories: Category[]): Category[] {
  return [...categories].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    return byName !== 0 ? byName : a.id.localeCompare(b.id);
  });
}

export function CategoriesPage() {
  const { api } = useAuth();
  const categoriesQuery = useCategories(api);
  const reactivateMutation = useReactivateCategory(api);
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<Category | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);

  function rememberFocus(trigger?: HTMLElement | null) {
    setReturnFocus(
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    );
  }

  const categories = useMemo(
    () => sortCategories(categoriesQuery.data ?? []),
    [categoriesQuery.data],
  );

  function notify(message: string, tone: ToastTone = "success") {
    setToast({ id: Date.now(), message, tone });
  }

  async function handleReactivate(category: Category) {
    try {
      await reactivateMutation.mutateAsync(category.id);
      notify("Category reactivated");
    } catch (error) {
      notify(messageForError(error), "error");
    }
  }

  return (
    <ToastProvider>
      <div className="flex min-w-0 flex-col gap-6">
        <header className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
            <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
              Categories
            </h1>
            <p className="max-w-2xl text-body text-ink-muted">
              Categories are flat: each product belongs to one group. Inactive categories stay on
              historical products and can be reactivated here.
            </p>
          </div>
          <Button
            className="h-11 w-full sm:h-10 sm:w-auto"
            leadingIcon={<Plus aria-hidden="true" className="size-4" />}
            onClick={(event) => {
              rememberFocus(event.currentTarget);
              setFormTarget({ mode: "create" });
            }}
          >
            Add category
          </Button>
        </header>

        {categoriesQuery.isPending ? (
          <CategoriesLoadingState onRetry={() => void categoriesQuery.refetch()} />
        ) : categoriesQuery.isError && !categoriesQuery.data ? (
          <CategoriesErrorState
            error={categoriesQuery.error}
            onRetry={() => void categoriesQuery.refetch()}
          />
        ) : categories.length === 0 ? (
          <CategoriesEmptyState
            onAdd={(trigger) => {
              rememberFocus(trigger);
              setFormTarget({ mode: "create" });
            }}
          />
        ) : (
          <CategoryTable
            actionsDisabled={reactivateMutation.isPending}
            categories={categories}
            onDeactivate={(category, trigger) => {
              rememberFocus(trigger);
              setDeactivateTarget(category);
            }}
            onEdit={(category, trigger) => {
              rememberFocus(trigger);
              setFormTarget({ mode: "edit", category });
            }}
            onReactivate={(category) => void handleReactivate(category)}
          />
        )}
      </div>

      {formTarget ? (
        <CategoryFormDialog
          categories={categories}
          category={formTarget.mode === "edit" ? formTarget.category : undefined}
          onClose={() => setFormTarget(null)}
          onSaved={(message) => {
            setFormTarget(null);
            notify(message);
          }}
          returnFocus={returnFocus}
        />
      ) : null}

      {deactivateTarget ? (
        <DeactivateCategoryDialog
          category={deactivateTarget}
          onClose={() => setDeactivateTarget(null)}
          onDeactivated={(message) => {
            setDeactivateTarget(null);
            notify(message);
          }}
          returnFocus={returnFocus}
        />
      ) : null}

      <ToastViewport />
      {toast ? (
        <Toast
          key={toast.id}
          onOpenChange={(open) => {
            if (!open) {
              setToast(null);
            }
          }}
          open
          tone={toast.tone}
        >
          {toast.tone === "error" ? (
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-terracotta-600"
            />
          ) : (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-sage-600" />
          )}
          <ToastTitle>{toast.message}</ToastTitle>
          <ToastClose />
        </Toast>
      ) : null}
    </ToastProvider>
  );
}
