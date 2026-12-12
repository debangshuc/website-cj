/**
 * Browser-only delivery helpers for the receipt PDF (08-screens/07 §7.1).
 * No print dialog, no server endpoint: generate a Blob, then either share,
 * open or click a temporary download anchor. The app never calls
 * `window.print()`.
 */

import { DEFAULT_RECEIPT_LOGO_PATH } from "./receipt-data";

export class ReceiptDownloadUnsupportedError extends Error {
  constructor() {
    super("PDF download requires a current browser.");
    this.name = "ReceiptDownloadUnsupportedError";
  }
}

export type ReceiptDeliveryResult = "downloaded" | "shared" | "opened" | "cancelled";

export interface ReceiptDeliveryEnvironment {
  document: Document;
  navigator: Pick<Navigator, "userAgent" | "canShare" | "share" | "maxTouchPoints">;
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
  open: (url: string) => Window | null;
  scheduleRevoke: (callback: () => void, delayMs: number) => void;
}

function browserEnvironment(): ReceiptDeliveryEnvironment {
  if (
    typeof document === "undefined" ||
    typeof navigator === "undefined" ||
    typeof URL?.createObjectURL !== "function"
  ) {
    throw new ReceiptDownloadUnsupportedError();
  }

  return {
    document,
    navigator,
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    open: (url) => window.open(url, "_blank", "noopener,noreferrer"),
    scheduleRevoke: (callback, delayMs) => window.setTimeout(callback, delayMs),
  };
}

function isAppleMobile(userAgent: string, maxTouchPoints = 0): boolean {
  /* iPadOS 13+ reports a desktop Macintosh user agent; touch points distinguish it. */
  return (
    /iPad|iPhone|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
  );
}

function isSafari(userAgent: string): boolean {
  return /Safari/i.test(userAgent) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR/i.test(userAgent);
}

function canSharePdf(environment: ReceiptDeliveryEnvironment, file: File): boolean {
  if (typeof environment.navigator.share !== "function") {
    return false;
  }

  if (typeof environment.navigator.canShare === "function") {
    try {
      return environment.navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }

  return true;
}

function clickDownloadAnchor(
  environment: ReceiptDeliveryEnvironment,
  blob: Blob,
  filename: string,
): void {
  const url = environment.createObjectURL(blob);
  const anchor = environment.document.createElement("a");

  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  environment.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  /* Give Safari/Chrome time to start reading the blob before revoking it. */
  environment.scheduleRevoke(() => environment.revokeObjectURL(url), 30_000);
}

/**
 * Deliver the generated PDF. On iOS/Safari the `download` attribute can be
 * ignored, so prefer the Web Share API with a real PDF `File`; if that is not
 * available, open the blob in a new tab with a "Save to Files" hint. Other
 * browsers use a temporary anchor download.
 */
export async function deliverReceiptPdf(
  blob: Blob,
  filename: string,
  environment: ReceiptDeliveryEnvironment = browserEnvironment(),
): Promise<ReceiptDeliveryResult> {
  const userAgent = environment.navigator.userAgent;
  const appleMobileOrSafari =
    isAppleMobile(userAgent, environment.navigator.maxTouchPoints) || isSafari(userAgent);
  const file =
    typeof File === "function" ? new File([blob], filename, { type: "application/pdf" }) : null;

  if (appleMobileOrSafari && file && canSharePdf(environment, file)) {
    try {
      await environment.navigator.share({
        title: filename,
        files: [file],
      });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return "cancelled";
      }
      /* Share failed for a non-cancel reason; fall through to opening the PDF. */
    }
  }

  if (appleMobileOrSafari) {
    const url = environment.createObjectURL(blob);
    const opened = environment.open(url);

    if (opened) {
      environment.scheduleRevoke(() => environment.revokeObjectURL(url), 60_000);
      return "opened";
    }

    environment.revokeObjectURL(url);
    throw new ReceiptDownloadUnsupportedError();
  }

  clickDownloadAnchor(environment, blob, filename);
  return "downloaded";
}

function readBlobAsDataUrl(blob: Blob, type: string): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;

    for (let index = 0; index < bytes.length; index += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }

    return `data:${type};base64,${btoa(binary)}`;
  });
}

async function convertToPngDataUrl(blob: Blob): Promise<string | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return null;
  }

  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");

    if (!context) {
      bitmap.close();
      return null;
    }

    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Embed the Settings logo as a data URI. WebP (the uploaded format) is
 * converted to PNG because PDF image XObjects are JPG/PNG; any failure returns
 * null so the document falls back to a text wordmark instead of failing.
 */
export async function loadReceiptLogo(
  url: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const source = url?.trim() || DEFAULT_RECEIPT_LOGO_PATH;

  try {
    const response = await fetchImpl(source, { credentials: "omit" });

    if (!response.ok) {
      return null;
    }

    const blob = await response.blob();

    if (blob.type === "image/png") {
      return await readBlobAsDataUrl(blob, "image/png");
    }

    if (blob.type === "image/jpeg" || blob.type === "image/jpg") {
      return await readBlobAsDataUrl(blob, "image/jpeg");
    }

    return await convertToPngDataUrl(blob);
  } catch {
    return null;
  }
}
