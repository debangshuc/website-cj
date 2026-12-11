"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/use-auth";
import { ApiError } from "@/lib/api";
import { DUPLICATE_CATEGORY_MESSAGE, messageForError, requestIdForError } from "../errors";
import { useCreateCategory, useUpdateCategory } from "../hooks";
import type { Category } from "../types";
import { DescriptionField } from "./description-field";

export const CATEGORY_NAME_MAX_LENGTH = 60;
export const CATEGORY_DESCRIPTION_MAX_LENGTH = 300;

function duplicateName(
  categories: Category[],
  name: string,
  excludeId?: string,
): Category | undefined {
  const normalised = name.trim().toLowerCase();

  return categories.find(
    (category) => category.id !== excludeId && category.name.trim().toLowerCase() === normalised,
  );
}

function validateName(name: string, categories: Category[], excludeId?: string): string | null {
  const trimmed = name.trim();

  if (trimmed.length === 0) {
    return "Enter a category name.";
  }

  if (trimmed.length > CATEGORY_NAME_MAX_LENGTH) {
    return `Keep the name to ${CATEGORY_NAME_MAX_LENGTH} characters or fewer.`;
  }

  if (duplicateName(categories, trimmed, excludeId)) {
    return DUPLICATE_CATEGORY_MESSAGE;
  }

  return null;
}

export interface CategoryFormDialogProps {
  categories: Category[];
  /** Present for edit; omitted for create. */
  category?: Category;
  /** Element focused before the dialog opened; focused again on close. */
  returnFocus?: HTMLElement | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function CategoryFormDialog({
  categories,
  category,
  returnFocus,
  onClose,
  onSaved,
}: CategoryFormDialogProps) {
  const { api } = useAuth();
  const createMutation = useCreateCategory(api);
  const updateMutation = useUpdateCategory(api);
  const pending = createMutation.isPending || updateMutation.isPending;
  const isEdit = Boolean(category);

  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  function handleOpenChange(open: boolean) {
    if (!open && !pending) {
      onClose();
    }
  }

  function resetMessages() {
    setFormError(null);
    setRequestId(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetMessages();

    const nextNameError = validateName(name, categories, category?.id);
    const trimmedDescription = description.trim();
    const nextDescriptionError =
      trimmedDescription.length > CATEGORY_DESCRIPTION_MAX_LENGTH
        ? `Keep the description to ${CATEGORY_DESCRIPTION_MAX_LENGTH} characters or fewer.`
        : null;

    setNameError(nextNameError);
    setDescriptionError(nextDescriptionError);

    if (nextNameError || nextDescriptionError) {
      return;
    }

    const input = {
      name: name.trim(),
      description: trimmedDescription.length > 0 ? trimmedDescription : null,
    };

    try {
      if (category) {
        await updateMutation.mutateAsync({ id: category.id, input });
        onSaved("Category updated");
      } else {
        await createMutation.mutateAsync(input);
        onSaved("Category created");
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "DUPLICATE_CATEGORY") {
        setNameError(error.message || DUPLICATE_CATEGORY_MESSAGE);
        return;
      }

      setFormError(messageForError(error));
      setRequestId(requestIdForError(error));
    }
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open>
      <DialogContent
        className="max-w-[30rem]"
        onCloseAutoFocus={(event) => {
          if (returnFocus) {
            event.preventDefault();
            returnFocus.focus();
          }
        }}
        size="form"
      >
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${category?.name}` : "Add category"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Renaming a category updates how products are grouped everywhere. Products keep their link by ID."
              : "Categories are flat: each product belongs to one category."}
          </DialogDescription>
        </DialogHeader>

        <form className="mt-5 flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
          {formError ? (
            <div
              className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
              role="alert"
            >
              <p>{formError}</p>
              {requestId ? <p className="mt-1 text-helper">Request ID: {requestId}</p> : null}
            </div>
          ) : null}

          <Input
            autoFocus
            disabled={pending}
            error={nameError ?? undefined}
            hint="Unique, case-insensitively. 1–60 characters."
            label="Name"
            maxLength={CATEGORY_NAME_MAX_LENGTH}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
              resetMessages();
            }}
            required
            value={name}
          />

          <DescriptionField
            disabled={pending}
            error={descriptionError ?? undefined}
            maxLength={CATEGORY_DESCRIPTION_MAX_LENGTH}
            onChange={(value) => {
              setDescription(value);
              setDescriptionError(null);
              resetMessages();
            }}
            value={description}
          />

          <DialogFooter>
            <Button disabled={pending} onClick={onClose} type="button" variant="secondary">
              Cancel
            </Button>
            <Button loading={pending} type="submit">
              {isEdit ? "Save changes" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
