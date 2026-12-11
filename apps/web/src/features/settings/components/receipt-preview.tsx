"use client";

import type { BusinessSettings } from "../types";

export interface ReceiptPreviewProps {
  business: Pick<BusinessSettings, "business_name" | "address" | "phone" | "email" | "logo_url">;
  footer?: string | null;
  showFooter?: boolean;
  /** Compact header-only preview for the Business section. */
  showSampleLines?: boolean;
}

function HeaderLine({ children }: { children: string }) {
  return <p className="text-small whitespace-pre-line text-ink-muted">{children}</p>;
}

/**
 * Receipt header/footer preview. It uses only text and borders so the content
 * stays readable without relying on colour (08-screens/10-settings.md §12).
 */
export function ReceiptPreview({
  business,
  footer,
  showFooter = true,
  showSampleLines = true,
}: ReceiptPreviewProps) {
  const name = business.business_name.trim() || "Your business name";
  const contact = [business.phone?.trim(), business.email?.trim()].filter(Boolean).join(" · ");
  const footerText = footer?.trim() ?? "";

  return (
    <section aria-label="Receipt preview" className="flex w-full flex-col gap-2">
      <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Receipt preview</p>

      <div className="rounded-md border border-border bg-surface p-4">
        <div className="flex items-start gap-3">
          {business.logo_url ? (
            // Public Supabase Storage URL; next/image would need remote patterns for every project host.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              alt=""
              className="mt-0.5 size-10 shrink-0 rounded-sm object-contain"
              src={business.logo_url}
            />
          ) : null}
          <div className="min-w-0">
            <p className="text-body-strong break-words text-ink">{name}</p>
            {business.address?.trim() ? <HeaderLine>{business.address}</HeaderLine> : null}
            {contact ? <HeaderLine>{contact}</HeaderLine> : null}
          </div>
        </div>

        {showSampleLines ? (
          <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3 text-small">
            <div className="flex items-center justify-between gap-3">
              <span className="text-ink-muted">Sample item</span>
              <span className="text-ink tabular-nums">₹450.00</span>
            </div>
            <div className="flex items-center justify-between gap-3 font-semibold">
              <span className="text-ink">Total</span>
              <span className="text-ink tabular-nums">₹450.00</span>
            </div>
          </div>
        ) : null}

        {showFooter ? (
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-small whitespace-pre-line text-ink-muted">
              {footerText || "Your receipt footer will appear here."}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
