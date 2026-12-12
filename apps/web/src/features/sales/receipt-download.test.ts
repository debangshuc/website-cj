import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deliverReceiptPdf,
  loadReceiptLogo,
  ReceiptDownloadUnsupportedError,
  type ReceiptDeliveryEnvironment,
} from "./receipt-download";

function fakeEnvironment({
  userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36",
  maxTouchPoints = 0,
  share,
  canShare,
  open,
}: {
  userAgent?: string;
  maxTouchPoints?: number;
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
  open?: (url: string) => Window | null;
} = {}): {
  environment: ReceiptDeliveryEnvironment;
  anchor: { current: HTMLAnchorElement | null };
  createObjectURL: ReturnType<typeof vi.fn>;
  revokeObjectURL: ReturnType<typeof vi.fn>;
  open: ReturnType<typeof vi.fn>;
  scheduleRevoke: ReturnType<typeof vi.fn>;
} {
  const anchor: { current: HTMLAnchorElement | null } = { current: null };
  const createObjectURL = vi.fn(() => "blob:retro-chibi-receipt");
  const revokeObjectURL = vi.fn();
  const scheduleRevoke = vi.fn();
  const openMock = vi.fn(open ?? (() => null));
  const documentCopy = document;
  const originalCreateElement = documentCopy.createElement.bind(documentCopy);

  vi.spyOn(documentCopy, "createElement").mockImplementation(((
    tagName: string,
    options?: ElementCreationOptions,
  ) => {
    const element = originalCreateElement(tagName, options);

    if (tagName === "a") {
      anchor.current = element as HTMLAnchorElement;
      element.click = vi.fn();
    }

    return element;
  }) as typeof document.createElement);

  const environment: ReceiptDeliveryEnvironment = {
    document: documentCopy,
    navigator: {
      userAgent,
      share,
      canShare,
      maxTouchPoints,
    } as unknown as Pick<Navigator, "userAgent" | "canShare" | "share" | "maxTouchPoints">,
    createObjectURL,
    revokeObjectURL,
    open: openMock,
    scheduleRevoke,
  };

  return {
    environment,
    anchor,
    createObjectURL,
    revokeObjectURL,
    open: openMock,
    scheduleRevoke,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deliverReceiptPdf", () => {
  it("clicks a temporary anchor with the exact filename and never prints", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { environment, anchor } = fakeEnvironment();
    const blob = new Blob(["%PDF-1.7"], { type: "application/pdf" });

    const result = await deliverReceiptPdf(
      blob,
      "retro-chibi-receipt_RC-000174_A4.pdf",
      environment,
    );

    expect(result).toBe("downloaded");
    expect(anchor.current).not.toBeNull();
    expect(anchor.current?.download).toBe("retro-chibi-receipt_RC-000174_A4.pdf");
    expect(anchor.current?.href).toBe("blob:retro-chibi-receipt");
    expect(environment.scheduleRevoke).toHaveBeenCalled();
    expect(print).not.toHaveBeenCalled();
  });

  it("uses the Web Share API with a PDF File on iOS Safari", async () => {
    const share = vi.fn(async (data: ShareData) => {
      void data;
      return undefined;
    });
    const { environment, open } = fakeEnvironment({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1",
      share,
      canShare: () => true,
    });
    const blob = new Blob(["%PDF-1.7"], { type: "application/pdf" });

    const result = await deliverReceiptPdf(
      blob,
      "retro-chibi-receipt_RC-000174_80mm.pdf",
      environment,
    );

    expect(result).toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    const payload = share.mock.calls[0][0];
    expect(payload.files?.[0]).toBeInstanceOf(File);
    expect(payload.files?.[0].name).toBe("retro-chibi-receipt_RC-000174_80mm.pdf");
    expect(payload.files?.[0].type).toBe("application/pdf");
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the PDF in a new tab on iOS when sharing is unavailable", async () => {
    const open = vi.fn(() => ({ closed: false }) as Window);
    const { environment } = fakeEnvironment({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1",
      open,
    });

    const result = await deliverReceiptPdf(
      new Blob(["%PDF-1.7"], { type: "application/pdf" }),
      "retro-chibi-receipt_RC-000174_A4.pdf",
      environment,
    );

    expect(result).toBe("opened");
    expect(open).toHaveBeenCalledWith("blob:retro-chibi-receipt");
    expect(environment.scheduleRevoke).toHaveBeenCalled();
  });

  it("treats a dismissed share sheet as cancelled, without a download or print", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const abort = new Error("Share cancelled");
    abort.name = "AbortError";
    const { environment } = fakeEnvironment({
      userAgent: "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) Safari/604.1",
      share: vi.fn(async () => {
        throw abort;
      }),
      canShare: () => true,
    });

    const result = await deliverReceiptPdf(
      new Blob(["%PDF-1.7"], { type: "application/pdf" }),
      "retro-chibi-receipt_RC-000174_A4.pdf",
      environment,
    );

    expect(result).toBe("cancelled");
    expect(print).not.toHaveBeenCalled();
  });

  it("does not treat desktop Chrome on a Mac as iOS", async () => {
    const { environment, anchor } = fakeEnvironment({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    });

    const result = await deliverReceiptPdf(
      new Blob(["%PDF-1.7"], { type: "application/pdf" }),
      "retro-chibi-receipt_RC-000174_A4.pdf",
      environment,
    );

    expect(result).toBe("downloaded");
    expect(anchor.current?.download).toBe("retro-chibi-receipt_RC-000174_A4.pdf");
  });

  it("raises an unsupported message when iOS cannot open a tab and there is no share", async () => {
    const { environment } = fakeEnvironment({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1",
      open: vi.fn(() => null),
    });

    await expect(
      deliverReceiptPdf(
        new Blob(["%PDF-1.7"], { type: "application/pdf" }),
        "retro-chibi-receipt_RC-000174_A4.pdf",
        environment,
      ),
    ).rejects.toBeInstanceOf(ReceiptDownloadUnsupportedError);
  });
});

describe("loadReceiptLogo", () => {
  it("embeds a same-origin JPEG as a data URI", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(["logo"], { type: "image/jpeg" }),
    }));

    const result = await loadReceiptLogo(null, fetchImpl as unknown as typeof fetch);

    expect(fetchImpl).toHaveBeenCalledWith("/brand/logo.jpeg", { credentials: "omit" });
    expect(result).toBe(`data:image/jpeg;base64,${btoa("logo")}`);
  });

  it("returns null on a failed fetch so the PDF falls back to a text wordmark", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, blob: async () => new Blob([]) }));

    await expect(
      loadReceiptLogo("https://cdn.test/logo.png", fetchImpl as unknown as typeof fetch),
    ).resolves.toBeNull();
  });

  it("returns null for an unsupported WebP when the canvas converter is unavailable", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(["webp"], { type: "image/webp" }),
    }));

    await expect(
      loadReceiptLogo("https://cdn.test/logo.webp", fetchImpl as unknown as typeof fetch),
    ).resolves.toBeNull();
  });
});
