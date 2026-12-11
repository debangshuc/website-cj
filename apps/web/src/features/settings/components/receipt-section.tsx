"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/use-auth";
import { TextareaField } from "@/features/inventory/components/textarea-field";
import { fieldErrorsFromError, messageForError, requestIdForError } from "../errors";
import { useUpdateReceipt } from "../hooks";
import type {
  BusinessSettings,
  DirtyChangeHandler,
  ReceiptSettings,
  SettingsNotify,
} from "../types";
import { validateReceiptFooter } from "../validation";
import { ReceiptPreview } from "./receipt-preview";
import { SectionFrame } from "./section-frame";

export interface ReceiptSectionProps {
  receipt: ReceiptSettings;
  business: BusinessSettings;
  notify: SettingsNotify;
  onDirtyChange: DirtyChangeHandler;
}

export function ReceiptSection({ receipt, business, notify, onDirtyChange }: ReceiptSectionProps) {
  const { api } = useAuth();
  const updateMutation = useUpdateReceipt(api);
  const [value, setValue] = useState(receipt.receipt_footer ?? "");
  const [baseline, setBaseline] = useState(receipt.receipt_footer ?? "");
  const [serverError, setServerError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const dirty = value !== baseline;
  const clientError = useMemo(() => validateReceiptFooter(value), [value]);
  const error = clientError ?? serverError;
  const canSave = dirty && !error && !updateMutation.isPending;

  useEffect(() => {
    onDirtyChange("receipt", dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    return () => onDirtyChange("receipt", false);
  }, [onDirtyChange]);

  async function handleSave() {
    setServerError(null);
    setFormError(null);
    setRequestId(null);

    const nextError = validateReceiptFooter(value);

    if (nextError) {
      return;
    }

    const trimmed = value.trim();

    try {
      const updated = await updateMutation.mutateAsync(trimmed.length > 0 ? trimmed : null);
      const nextValue = updated.receipt_footer ?? "";
      setValue(nextValue);
      setBaseline(nextValue);
      notify("Receipt settings saved");
    } catch (caught) {
      const fieldErrors = fieldErrorsFromError(caught);

      if (fieldErrors.receipt_footer) {
        setServerError(fieldErrors.receipt_footer);
        return;
      }

      setFormError(messageForError(caught));
      setRequestId(requestIdForError(caught));
    }
  }

  return (
    <SectionFrame
      canSave={canSave}
      dirty={dirty}
      footerNote="Appears on every newly downloaded receipt."
      onSubmit={() => void handleSave()}
      saving={updateMutation.isPending}
      testId="receipt-section"
      title="Receipt"
      description="The footer sits below the total on every receipt PDF. The A4 or 80 mm format is chosen at download time."
    >
      {formError ? (
        <div
          className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
          role="alert"
        >
          <p>{formError}</p>
          {requestId ? <p className="mt-1 text-helper">Request ID: {requestId}</p> : null}
          <Button
            className="mt-2 h-11 sm:h-9"
            onClick={() => void handleSave()}
            size="sm"
            variant="secondary"
          >
            Try again
          </Button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <TextareaField
          disabled={updateMutation.isPending}
          error={error ?? undefined}
          hint="Optional. Appears below the total on every receipt PDF."
          id="settings-receipt-footer"
          label="Receipt footer"
          maxLength={300}
          onChange={(next) => {
            setValue(next);
            setServerError(null);
            setFormError(null);
            setRequestId(null);
          }}
          rows={4}
          value={value}
        />

        <ReceiptPreview business={business} footer={value} showSampleLines={false} />
      </div>
    </SectionFrame>
  );
}
