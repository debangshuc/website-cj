"use client";

import { useEffect, useMemo, useState } from "react";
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
import { fieldErrorsFromError, messageForError, requestIdForError } from "../errors";
import { useRemoveLogo, useUpdateBusiness, useUploadLogo } from "../hooks";
import type { BusinessSettings, DirtyChangeHandler, SettingsNotify } from "../types";
import { normaliseBusinessValues, validateBusiness, type BusinessValues } from "../validation";
import { FieldErrorSummary } from "./field-error-summary";
import { LogoField } from "./logo-field";
import { ReceiptPreview } from "./receipt-preview";
import { SectionFrame } from "./section-frame";
import { TextareaField } from "@/features/inventory/components/textarea-field";

const FIELD_IDS = {
  business_name: "settings-business-name",
  address: "settings-business-address",
  phone: "settings-business-phone",
  email: "settings-business-email",
} as const;

const FIELD_LABELS = {
  business_name: "Business name",
  address: "Address",
  phone: "Phone",
  email: "Email",
} as const;

function valuesFrom(business: BusinessSettings): BusinessValues {
  return {
    business_name: business.business_name,
    address: business.address ?? "",
    phone: business.phone ?? "",
    email: business.email ?? "",
  };
}

export interface BusinessSectionProps {
  business: BusinessSettings;
  receiptFooter: string | null;
  notify: SettingsNotify;
  onDirtyChange: DirtyChangeHandler;
}

export function BusinessSection({
  business,
  receiptFooter,
  notify,
  onDirtyChange,
}: BusinessSectionProps) {
  const { api } = useAuth();
  const updateMutation = useUpdateBusiness(api);
  const uploadMutation = useUploadLogo(api);
  const removeMutation = useRemoveLogo(api);

  const [values, setValues] = useState<BusinessValues>(() => valuesFrom(business));
  const [baseline, setBaseline] = useState<BusinessValues>(() => valuesFrom(business));
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);

  const dirty = useMemo(
    () => JSON.stringify(values) !== JSON.stringify(baseline),
    [baseline, values],
  );
  const clientErrors = useMemo(() => validateBusiness(values), [values]);
  const errors = useMemo(
    () => ({ ...clientErrors, ...serverErrors }),
    [clientErrors, serverErrors],
  );
  const canSave = dirty && Object.keys(errors).length === 0 && !updateMutation.isPending;

  useEffect(() => {
    onDirtyChange("business", dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    return () => onDirtyChange("business", false);
  }, [onDirtyChange]);

  function setField(field: keyof BusinessValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setServerErrors({});
    setFormError(null);
    setRequestId(null);
  }

  async function handleSave() {
    setFormError(null);
    setRequestId(null);

    const payload = normaliseBusinessValues(values);
    const nextClientErrors = validateBusiness(values);

    if (Object.keys(nextClientErrors).length > 0) {
      return;
    }

    try {
      const updated = await updateMutation.mutateAsync(payload);
      const nextValues = valuesFrom(updated);
      setValues(nextValues);
      setBaseline(nextValues);
      setServerErrors({});
      notify("Business profile saved");
    } catch (error) {
      const fieldErrors = fieldErrorsFromError(error);

      if (Object.keys(fieldErrors).length > 0) {
        setServerErrors(fieldErrors);
        return;
      }

      setFormError(messageForError(error));
      setRequestId(requestIdForError(error));
    }
  }

  async function handleUploadLogo(file: File) {
    setLogoError(null);
    setLogoFile(file);

    try {
      await uploadMutation.mutateAsync(file);
      notify("Business logo updated");
    } catch (error) {
      setLogoError(messageForError(error));
    } finally {
      setLogoFile(null);
    }
  }

  async function handleRemoveLogo() {
    setLogoError(null);

    try {
      await removeMutation.mutateAsync();
      setConfirmRemove(false);
      notify("Business logo removed");
    } catch (error) {
      setLogoError(messageForError(error));
      setConfirmRemove(false);
    }
  }

  const previewValues = normaliseBusinessValues(values);

  return (
    <>
      <SectionFrame
        canSave={canSave}
        dirty={dirty}
        footerNote="Saved changes update receipts, /meta and the login copy."
        onSubmit={() => void handleSave()}
        saving={updateMutation.isPending}
        testId="business-section"
        title="Business profile"
        description="Shown on receipts and the sign-in page. Currency and timezone are fixed to INR and Asia/Kolkata in this release."
      >
        <FieldErrorSummary errors={errors} fieldIds={FIELD_IDS} labels={FIELD_LABELS} />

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
          <div className="flex min-w-0 flex-col gap-4">
            <Input
              autoComplete="organization"
              disabled={updateMutation.isPending}
              error={errors.business_name}
              id={FIELD_IDS.business_name}
              label="Business name"
              maxLength={120}
              onChange={(event) => setField("business_name", event.target.value)}
              required
              value={values.business_name}
            />

            <TextareaField
              disabled={updateMutation.isPending}
              error={errors.address}
              hint="Optional. Shown under the business name on receipts."
              id={FIELD_IDS.address}
              label="Address"
              maxLength={300}
              onChange={(value) => setField("address", value)}
              rows={3}
              value={values.address}
            />

            <Input
              autoComplete="tel"
              disabled={updateMutation.isPending}
              error={errors.phone}
              hint="Optional. Digits, spaces, +, - and parentheses."
              id={FIELD_IDS.phone}
              label="Phone"
              maxLength={30}
              onChange={(event) => setField("phone", event.target.value)}
              type="tel"
              value={values.phone}
            />

            <Input
              autoComplete="email"
              disabled={updateMutation.isPending}
              error={errors.email}
              hint="Optional. Used on receipts only."
              id={FIELD_IDS.email}
              label="Email"
              maxLength={254}
              onChange={(event) => setField("email", event.target.value)}
              type="email"
              value={values.email}
            />

            <LogoField
              disabled={updateMutation.isPending}
              error={logoError ?? undefined}
              file={logoFile}
              logoUrl={business.logo_url}
              onRemove={() => {
                setReturnFocus(
                  document.activeElement instanceof HTMLElement ? document.activeElement : null,
                );
                setConfirmRemove(true);
              }}
              onUpload={(file) => void handleUploadLogo(file)}
              removing={removeMutation.isPending}
              uploading={uploadMutation.isPending}
            />
          </div>

          <ReceiptPreview
            business={{ ...previewValues, logo_url: business.logo_url }}
            footer={receiptFooter}
          />
        </div>
      </SectionFrame>

      <Dialog onOpenChange={setConfirmRemove} open={confirmRemove}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            if (returnFocus) {
              event.preventDefault();
              returnFocus.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Remove the business logo?</DialogTitle>
            <DialogDescription>
              Receipts will show the business name without a logo. You can upload a new logo at any
              time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button autoFocus onClick={() => setConfirmRemove(false)} variant="secondary">
              Cancel
            </Button>
            <Button
              loading={removeMutation.isPending}
              onClick={() => void handleRemoveLogo()}
              variant="danger"
            >
              Remove logo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
