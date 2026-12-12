"use client";

import { Check, ChevronDown, Download } from "lucide-react";
import type { Ref } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ToastTone } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/lib/cn";
import { useReceiptMeta } from "../hooks";
import { deliverReceiptPdf, loadReceiptLogo } from "../receipt-download";
import {
  buildReceiptData,
  readReceiptFormat,
  receiptFormatLabel,
  RECEIPT_FORMATS,
  writeReceiptFormat,
  type ReceiptFormat,
} from "../receipt-data";
import type { SaleDetail } from "../types";

export interface ReceiptDownloadButtonProps {
  sale: SaleDetail;
  onNotify: (title: string, tone: ToastTone, description?: string) => void;
  onError: (error: unknown, retry: () => void) => void;
  mainButtonRef?: Ref<HTMLButtonElement>;
  className?: string;
}

/**
 * Split download button (08-screens/07 §7.1). The main action uses the last
 * format chosen on this device (A4 by default); the chevron offers both.
 * `@react-pdf/renderer` and the document module are imported only inside the
 * click handler.
 */
export function ReceiptDownloadButton({
  sale,
  onNotify,
  onError,
  mainButtonRef,
  className,
}: ReceiptDownloadButtonProps) {
  const { api, user } = useAuth();
  const metaQuery = useReceiptMeta(api, { enabled: Boolean(user) });
  const [format, setFormat] = useState<ReceiptFormat>(() => readReceiptFormat());
  const [pending, setPending] = useState<ReceiptFormat | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  async function handleDownload(nextFormat: ReceiptFormat) {
    if (pending) {
      return;
    }

    setPending(nextFormat);

    try {
      let meta = metaQuery.data;

      if (!meta) {
        const result = await metaQuery.refetch();
        meta = result.data;
      }

      if (!meta) {
        throw new Error("Receipt business details are unavailable.");
      }

      const data = buildReceiptData(sale, meta, nextFormat);
      const [{ renderReceiptPdf }, logoDataUrl] = await Promise.all([
        import("../receipt-pdf"),
        loadReceiptLogo(data.logoUrl),
      ]);
      const blob = await renderReceiptPdf(data, logoDataUrl);
      const result = await deliverReceiptPdf(blob, data.filename);

      setFormat(nextFormat);
      writeReceiptFormat(nextFormat);

      if (result === "opened") {
        onNotify(
          "Receipt opened",
          "info",
          "Use Share → Save to Files to keep the PDF on this device.",
        );
      } else if (result !== "cancelled") {
        onNotify("Receipt downloaded", "success", data.filename);
      }
    } catch (error) {
      onError(error, () => {
        void handleDownload(nextFormat);
      });
    } finally {
      setPending(null);
    }
  }

  function chooseFormat(nextFormat: ReceiptFormat) {
    setMenuOpen(false);
    setFormat(nextFormat);
    writeReceiptFormat(nextFormat);
    void handleDownload(nextFormat);
  }

  const busy = pending !== null;

  return (
    <div className={cn("inline-flex min-w-0", className)}>
      <Button
        aria-busy={busy || undefined}
        className={cn(
          "h-11 min-w-0 flex-1 rounded-r-none sm:flex-none md:h-10",
          busy && "min-w-40",
        )}
        loading={busy}
        onClick={() => void handleDownload(format)}
        ref={mainButtonRef}
        variant="secondary"
      >
        {busy ? `Preparing ${pending} PDF…` : "Download receipt"}
      </Button>

      <DropdownMenu onOpenChange={setMenuOpen} open={menuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label="Choose receipt format"
            className="-ml-px h-11 w-11 rounded-l-none px-0 sm:w-10 md:h-10"
            disabled={busy}
            variant="secondary"
          >
            <ChevronDown aria-hidden="true" className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Receipt format</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {RECEIPT_FORMATS.map((option) => (
            <DropdownMenuItem
              icon={
                option === format ? (
                  <Check aria-hidden="true" className="size-4" />
                ) : (
                  <Download aria-hidden="true" className="size-4" />
                )
              }
              key={option}
              onSelect={() => chooseFormat(option)}
            >
              {receiptFormatLabel(option)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
