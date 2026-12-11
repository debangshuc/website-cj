"use client";

import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";

export interface SectionFrameProps {
  title: string;
  description: string;
  children: ReactNode;
  dirty: boolean;
  canSave: boolean;
  saving: boolean;
  onSubmit: () => void;
  saveLabel?: string;
  footerNote?: string;
  testId?: string;
}

/**
 * One settings section: title, form body and its own save bar. Each section
 * saves independently (08-screens/10-settings.md §9). The footer sticks to the
 * bottom of the viewport on mobile.
 */
export function SectionFrame({
  title,
  description,
  children,
  dirty,
  canSave,
  saving,
  onSubmit,
  saveLabel = "Save changes",
  footerNote,
  testId,
}: SectionFrameProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (canSave && !saving) {
      onSubmit();
    }
  }

  return (
    <form data-testid={testId} noValidate onSubmit={handleSubmit}>
      <Card>
        <CardHeader>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-h3 text-ink">{title}</h2>
            <p className="text-small text-ink-muted">{description}</p>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">{children}</CardContent>

        <CardFooter className="sticky bottom-0 z-10 justify-between gap-3 rounded-b-lg bg-surface">
          <p aria-live="polite" className="text-helper text-ink-muted">
            {dirty ? "Unsaved changes" : (footerNote ?? "")}
          </p>
          <Button disabled={!canSave} loading={saving} type="submit">
            {saveLabel}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
