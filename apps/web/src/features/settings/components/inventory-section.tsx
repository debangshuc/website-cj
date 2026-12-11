"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/use-auth";
import { fieldErrorsFromError, messageForError, requestIdForError } from "../errors";
import { useUpdateInventory } from "../hooks";
import type { DirtyChangeHandler, InventorySettings, SettingsNotify } from "../types";
import { validateThreshold } from "../validation";
import { SectionFrame } from "./section-frame";

export interface InventorySectionProps {
  inventory: InventorySettings;
  notify: SettingsNotify;
  onDirtyChange: DirtyChangeHandler;
}

export function InventorySection({ inventory, notify, onDirtyChange }: InventorySectionProps) {
  const { api } = useAuth();
  const updateMutation = useUpdateInventory(api);
  const [value, setValue] = useState(() => String(inventory.default_low_stock_threshold));
  const [baseline, setBaseline] = useState(() => String(inventory.default_low_stock_threshold));
  const [serverError, setServerError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const dirty = value !== baseline;
  const clientError = useMemo(() => validateThreshold(value), [value]);
  const error = clientError ?? serverError;
  const canSave = dirty && !error && !updateMutation.isPending;

  useEffect(() => {
    onDirtyChange("inventory", dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    return () => onDirtyChange("inventory", false);
  }, [onDirtyChange]);

  async function handleSave() {
    setServerError(null);
    setFormError(null);
    setRequestId(null);

    const nextError = validateThreshold(value);

    if (nextError) {
      return;
    }

    try {
      const updated = await updateMutation.mutateAsync(Number(value.trim()));
      setValue(String(updated.default_low_stock_threshold));
      setBaseline(String(updated.default_low_stock_threshold));
      notify("Inventory defaults saved");
    } catch (caught) {
      const fieldErrors = fieldErrorsFromError(caught);

      if (fieldErrors.default_low_stock_threshold) {
        setServerError(fieldErrors.default_low_stock_threshold);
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
      footerNote="Existing products keep their own threshold."
      onSubmit={() => void handleSave()}
      saving={updateMutation.isPending}
      testId="inventory-section"
      title="Inventory defaults"
      description="Set the starting point for new products. This never changes products that already exist."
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

      <div className="max-w-sm">
        <Input
          disabled={updateMutation.isPending}
          error={error ?? undefined}
          hint="New products start with this threshold. You can change it per product."
          id="settings-low-stock-threshold"
          inputMode="numeric"
          label="Default low-stock threshold"
          max={100_000}
          min={0}
          onChange={(event) => {
            setValue(event.target.value);
            setServerError(null);
            setFormError(null);
            setRequestId(null);
          }}
          required
          type="number"
          value={value}
        />
      </div>

      <p className="text-small text-ink-muted">
        <Link
          className="font-semibold text-sage-700 underline-offset-4 hover:underline"
          href="/inventory?stock=low"
        >
          View products that are low in stock
        </Link>
      </p>
    </SectionFrame>
  );
}
