import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { navigationMockState } from "@/test/next-navigation";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { SALE_DETAIL } from "@/test/sales-fixtures";
import { renderWithAuth } from "@/test/render-with-auth";
import { deliverReceiptPdf, loadReceiptLogo } from "../receipt-download";
import { RECEIPT_FORMAT_STORAGE_KEY } from "../receipt-data";
import { renderReceiptPdf } from "../receipt-pdf";
import { ReceiptDownloadButton } from "./receipt-download-button";

vi.mock("next/navigation", () => import("@/test/next-navigation"));

vi.mock("../receipt-pdf", () => ({
  renderReceiptPdf: vi.fn(),
}));

vi.mock("../receipt-download", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;

  return {
    ...actual,
    deliverReceiptPdf: vi.fn(),
    loadReceiptLogo: vi.fn(),
  };
});

const API_BASE = getApiBaseUrl();
const META_URL = `${API_BASE}/meta`;
const ME_URL = `${API_BASE}/me`;

const renderReceiptPdfMock = vi.mocked(renderReceiptPdf);
const deliverReceiptPdfMock = vi.mocked(deliverReceiptPdf);
const loadReceiptLogoMock = vi.mocked(loadReceiptLogo);

function renderButton(overrides: Partial<Parameters<typeof ReceiptDownloadButton>[0]> = {}) {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(META_URL, () =>
      HttpResponse.json({
        data: {
          business: {
            business_name: "Retro Chibi",
            address: "12 Bun Lane\nKolkata 700001",
            phone: "+91 98765 43210",
            email: "hello@retrochibi.test",
            logo_url: null,
          },
          receipt: { receipt_footer: "Thank you for shopping with Retro Chibi." },
          timezone: "Asia/Kolkata",
          currency: "INR",
        },
      }),
    ),
  );

  const onNotify = vi.fn();
  const onError = vi.fn();
  const fake = createFakeSupabase(createTestSession());
  const result = renderWithAuth(
    <ReceiptDownloadButton
      onError={onError}
      onNotify={onNotify}
      sale={SALE_DETAIL}
      {...overrides}
    />,
    { client: fake.client },
  );

  return { ...result, onNotify, onError };
}

beforeEach(() => {
  navigationMockState.pathname = "/sales";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
  renderReceiptPdfMock.mockReset();
  renderReceiptPdfMock.mockResolvedValue(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
  deliverReceiptPdfMock.mockReset();
  deliverReceiptPdfMock.mockResolvedValue("downloaded");
  loadReceiptLogoMock.mockReset();
  loadReceiptLogoMock.mockResolvedValue(null);
});

describe("ReceiptDownloadButton", () => {
  it("downloads the remembered A4 format from the main button", async () => {
    const user = userEvent.setup();
    const { onNotify } = renderButton();

    await user.click(screen.getByRole("button", { name: "Download receipt" }));

    await waitFor(() => expect(renderReceiptPdfMock).toHaveBeenCalledTimes(1));
    const [data, logo] = renderReceiptPdfMock.mock.calls[0];
    expect(data.format).toBe("A4");
    expect(data.filename).toBe("retro-chibi-receipt_RC-000174_A4.pdf");
    expect(logo).toBeNull();
    expect(deliverReceiptPdfMock).toHaveBeenCalledWith(
      expect.any(Blob),
      "retro-chibi-receipt_RC-000174_A4.pdf",
    );
    expect(onNotify).toHaveBeenCalledWith(
      "Receipt downloaded",
      "success",
      "retro-chibi-receipt_RC-000174_A4.pdf",
    );
  });

  it("remembers the 80 mm choice and uses it for later downloads", async () => {
    const user = userEvent.setup();
    renderButton();

    await user.click(screen.getByRole("button", { name: "Choose receipt format" }));
    await user.click(await screen.findByRole("menuitem", { name: /80 mm PDF/ }));

    await waitFor(() => expect(renderReceiptPdfMock).toHaveBeenCalled());
    expect(renderReceiptPdfMock.mock.calls[0][0].format).toBe("80mm");
    expect(window.localStorage.getItem(RECEIPT_FORMAT_STORAGE_KEY)).toBe("80mm");

    renderReceiptPdfMock.mockClear();
    await user.click(screen.getByRole("button", { name: "Download receipt" }));
    await waitFor(() => expect(renderReceiptPdfMock).toHaveBeenCalledTimes(1));
    expect(renderReceiptPdfMock.mock.calls[0][0].format).toBe("80mm");
    expect(screen.getAllByRole("button", { name: "Download receipt" })).toHaveLength(1);
  });

  it("opens the format menu with the keyboard and selects 80 mm", async () => {
    const user = userEvent.setup();
    renderButton();

    screen.getByRole("button", { name: "Choose receipt format" }).focus();
    await user.keyboard("{Enter}");
    const option = await screen.findByRole("menuitem", { name: /80 mm PDF/ });
    option.focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(renderReceiptPdfMock).toHaveBeenCalled());
    expect(renderReceiptPdfMock.mock.calls[0][0].format).toBe("80mm");
  });

  it("uses a format already remembered on this device", async () => {
    window.localStorage.setItem(RECEIPT_FORMAT_STORAGE_KEY, "80mm");
    const user = userEvent.setup();
    renderButton();

    await user.click(screen.getByRole("button", { name: "Download receipt" }));

    await waitFor(() => expect(renderReceiptPdfMock).toHaveBeenCalled());
    expect(renderReceiptPdfMock.mock.calls[0][0].format).toBe("80mm");
  });

  it("shows a preparing state while the PDF is generated", async () => {
    let resolvePdf: ((blob: Blob) => void) | undefined;
    renderReceiptPdfMock.mockReturnValue(
      new Promise((resolve) => {
        resolvePdf = resolve;
      }),
    );
    const user = userEvent.setup();
    renderButton();

    await user.click(screen.getByRole("button", { name: "Download receipt" }));

    expect(await screen.findByRole("button", { name: /Preparing A4 PDF/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Preparing A4 PDF/ })).toHaveAttribute(
      "aria-busy",
      "true",
    );

    resolvePdf?.(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Download receipt" })).toBeEnabled(),
    );
  });

  it("keeps the page and hands Retry back after a generation failure", async () => {
    renderReceiptPdfMock.mockRejectedValue(new Error("render failed"));
    const user = userEvent.setup();
    const { onError } = renderButton();

    await user.click(screen.getByRole("button", { name: "Download receipt" }));

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    const [error, retry] = onError.mock.calls[0];
    expect(error).toBeInstanceOf(Error);
    expect(screen.getByRole("button", { name: "Download receipt" })).toBeEnabled();

    renderReceiptPdfMock.mockResolvedValue(new Blob(["%PDF-1.7"], { type: "application/pdf" }));
    retry();
    await waitFor(() => expect(renderReceiptPdfMock).toHaveBeenCalledTimes(2));
  });

  it("explains an opened PDF on iOS instead of claiming a download", async () => {
    deliverReceiptPdfMock.mockResolvedValue("opened");
    const user = userEvent.setup();
    const { onNotify } = renderButton();

    await user.click(screen.getByRole("button", { name: "Download receipt" }));

    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith(
        "Receipt opened",
        "info",
        "Use Share → Save to Files to keep the PDF on this device.",
      ),
    );
  });
});
