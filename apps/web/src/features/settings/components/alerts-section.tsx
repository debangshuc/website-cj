"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth/use-auth";
import { fieldErrorsFromError, messageForError, requestIdForError } from "../errors";
import { useUpdateAlerts } from "../hooks";
import type { AlertsSettings, DirtyChangeHandler, SettingsNotify } from "../types";
import { SectionFrame } from "./section-frame";

export interface AlertsSectionProps {
  alerts: AlertsSettings;
  notify: SettingsNotify;
  onDirtyChange: DirtyChangeHandler;
}

export function AlertsSection({ alerts, notify, onDirtyChange }: AlertsSectionProps) {
  const { api } = useAuth();
  const updateMutation = useUpdateAlerts(api);
  const [enabled, setEnabled] = useState(alerts.alerts_enabled);
  const [baseline, setBaseline] = useState(alerts.alerts_enabled);
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  const dirty = enabled !== baseline;
  const canSave = dirty && !updateMutation.isPending;

  useEffect(() => {
    onDirtyChange("alerts", dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    return () => onDirtyChange("alerts", false);
  }, [onDirtyChange]);

  async function handleSave() {
    setFormError(null);
    setRequestId(null);

    try {
      const updated = await updateMutation.mutateAsync(enabled);
      setEnabled(updated.alerts_enabled);
      setBaseline(updated.alerts_enabled);
      notify("Alert settings saved");
    } catch (caught) {
      const fieldErrors = fieldErrorsFromError(caught);

      if (Object.keys(fieldErrors).length > 0) {
        setFormError(Object.values(fieldErrors)[0] ?? null);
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
      footerNote="Low-stock counts and filters stay available when alerts are off."
      onSubmit={() => void handleSave()}
      saving={updateMutation.isPending}
      testId="alerts-section"
      title="Alerts"
      description="Choose whether the dashboard shows the low-stock alert card. Alerts appear inside the app only."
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

      <div className="flex max-w-xl flex-col gap-2">
        <Switch
          checked={enabled}
          disabled={updateMutation.isPending}
          hint="Shows the dashboard alert card and the low-stock count badge."
          id="settings-alerts-enabled"
          label="Low-stock alerts"
          onCheckedChange={(next) => {
            setEnabled(next);
            setFormError(null);
            setRequestId(null);
          }}
        />
        <p className="text-helper text-ink-muted">
          Alerts appear inside the app. Email alerts are not available in this release.
        </p>
      </div>
    </SectionFrame>
  );
}
