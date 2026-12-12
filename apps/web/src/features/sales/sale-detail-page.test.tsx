import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { SALE_DETAIL, SALE_DETAIL_VOID, staffSaleDetail } from "@/test/sales-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { AuthProfile } from "@/features/auth/types";
import type { SaleDetail } from "./types";
import { renderReceiptPdf } from "./receipt-pdf";
import { SaleDetailPage } from "./sale-detail-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("./receipt-pdf", () => ({
  renderReceiptPdf: vi.fn(),
}));

const renderReceiptPdfMock = vi.mocked(renderReceiptPdf);

configure({ asyncUtilTimeout: 6_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const META_URL = `${API_BASE}/meta`;
const SALES_URL = `${API_BASE}/sales`;
const VOID_URL = `${SALES_URL}/${SALE_DETAIL.id}/void`;

function mockReceiptMeta() {
  server.use(
    http.get(META_URL, () =>
      HttpResponse.json({
        data: {
          business: {
            business_name: "Retro Chibi",
            address: "12 Bun Lane, Kolkata 700001",
            phone: "+91 98765 43210",
            email: "hello@retrochibi.test",
            logo_url: null,
          },
          receipt: { receipt_footer: "Thank you for shopping with Retro Chibi." },
        },
      }),
    ),
  );
}

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function mockStaffProfile() {
  mockProfile(
    createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
  );
}

function mockDetail(sale: SaleDetail = SALE_DETAIL) {
  server.use(http.get(`${SALES_URL}/${sale.id}`, () => HttpResponse.json({ data: sale })));
}

function renderPage(search = "") {
  navigationMockState.pathname = `/sales/${SALE_DETAIL.id}`;
  navigationMockState.searchParams = new URLSearchParams(search);
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SaleDetailPage saleId={SALE_DETAIL.id} />, { client: fake.client });
}

async function findSaleHeading() {
  return screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });
}

async function openVoidDialog() {
  const user = userEvent.setup();
  renderPage();
  await findSaleHeading();
  await user.click(screen.getByRole("button", { name: "Void sale" }));
  return { dialog: await screen.findByRole("dialog"), user };
}

function errorEnvelope(code: string, message: string, requestId: string) {
  return HttpResponse.json(
    { error: { code, message, request_id: requestId } },
    { status: code === "NOT_FOUND" ? 404 : 409 },
  );
}

beforeEach(() => {
  navigationMockState.pathname = "/sales";
  navigationMockState.searchParams = new URLSearchParams();
  routerMock.push.mockReset();
  routerMock.replace.mockReset();
  routerMock.back.mockReset();
  window.localStorage.clear();
  renderReceiptPdfMock.mockReset();
  mockReceiptMeta();
});

describe("sale detail — display", () => {
  it("shows the header, customer/payment/note snapshots and audit metadata", async () => {
    mockProfile();
    mockDetail();
    renderPage();

    expect(await findSaleHeading()).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText(/Recorded by Staff Name/)).toBeInTheDocument();

    expect(screen.getByText("A. Sharma")).toBeInTheDocument();
    expect(screen.getByText("98765 43210")).toBeInTheDocument();
    expect(screen.getByText("UPI")).toBeInTheDocument();
    expect(screen.getByText("Gift wrap")).toBeInTheDocument();
    expect(screen.getByText("Staff Name")).toBeInTheDocument();
  });

  it("shows item snapshots and totals to the Owner, including cost and margin", async () => {
    mockProfile();
    mockDetail();
    renderPage();
    await findSaleHeading();

    const table = screen.getByRole("table", { name: "Items sold on RC-000174" });
    expect(within(table).getByText("Chibi Tote Bag")).toBeInTheDocument();
    expect(within(table).getByText("SKU-000003")).toBeInTheDocument();
    expect(within(table).getByText("Chibi Enamel Pin")).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Unit cost" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Line profit" })).toBeInTheDocument();
    expect(within(table).getByText("₹358.00")).toBeInTheDocument();
    expect(within(table).getByText("₹89.00")).toBeInTheDocument();
    expect(within(table).getByText(/2 items · 3 units/)).toBeInTheDocument();

    expect(screen.getAllByText("₹927.00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Total cost")).toBeInTheDocument();
    expect(screen.getByText("₹480.00")).toBeInTheDocument();
    expect(screen.getByText("Gross profit")).toBeInTheDocument();
    expect(screen.getByText("₹447.00")).toBeInTheDocument();
    expect(screen.getByText("Gross margin")).toBeInTheDocument();
    expect(screen.getByText("48.2%")).toBeInTheDocument();
  });

  it("hides every cost and profit field from Staff", async () => {
    mockStaffProfile();
    mockDetail(staffSaleDetail());
    renderPage();
    await findSaleHeading();

    expect(screen.getByText("A. Sharma")).toBeInTheDocument();
    expect(screen.getAllByText("₹927.00").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("Total cost")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross margin")).not.toBeInTheDocument();
    expect(screen.queryByText("₹480.00")).not.toBeInTheDocument();

    const table = screen.getByRole("table", { name: "Items sold on RC-000174" });
    expect(
      within(table).queryByRole("columnheader", { name: "Unit cost" }),
    ).not.toBeInTheDocument();
    expect(
      within(table).queryByRole("columnheader", { name: "Line profit" }),
    ).not.toBeInTheDocument();
    expect(within(table).queryByText(/Cost ₹/)).not.toBeInTheDocument();
    expect(within(table).queryByText(/Profit ₹/)).not.toBeInTheDocument();
  });

  it("shows the voided banner, keeps values and hides the void action", async () => {
    mockProfile();
    mockDetail(SALE_DETAIL_VOID);
    renderPage();
    await findSaleHeading();

    expect(screen.getByText("Voided")).toBeInTheDocument();
    const banner = screen.getByTestId("sale-voided-banner");
    expect(
      within(banner).getByText(/Voided on 08 Dec 2026, 2:45 PM by Owner Name/),
    ).toBeInTheDocument();
    expect(within(banner).getByText(/Wrong quantity entered/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Void sale" })).not.toBeInTheDocument();
    expect(screen.getAllByText("₹927.00").length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the void reason visible to Staff while still redacting cost", async () => {
    mockStaffProfile();
    mockDetail(staffSaleDetail(SALE_DETAIL_VOID));
    renderPage();

    expect(await screen.findByText("Voided")).toBeInTheDocument();
    expect(screen.getByTestId("sale-voided-banner")).toHaveTextContent("Wrong quantity entered");
    expect(screen.queryByText("Total cost")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
  });

  it("renders the receipt split button for both roles without a print dialog", async () => {
    mockProfile();
    mockDetail();
    renderPage();
    await findSaleHeading();

    expect(screen.getByRole("button", { name: "Download receipt" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Choose receipt format" })).toBeEnabled();
    expect(screen.queryByText(/Receipt download is coming soon/)).not.toBeInTheDocument();
  });

  it("keeps the sale visible and offers Retry when PDF generation fails", async () => {
    mockProfile();
    mockDetail();
    renderReceiptPdfMock.mockRejectedValueOnce(new Error("render failed"));
    const user = userEvent.setup();
    renderPage();
    await findSaleHeading();

    await user.click(screen.getByRole("button", { name: "Download receipt" }));

    expect(await screen.findByText("Could not create the PDF. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(await findSaleHeading()).toBeInTheDocument();
  });

  it("focuses the receipt button from the list deep link", async () => {
    mockProfile();
    mockDetail();
    renderPage("action=receipt");

    expect(await screen.findByText("Receipt ready to download")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Download receipt" })).toHaveFocus(),
    );
    expect(routerMock.replace).toHaveBeenCalled();
  });

  it("shows the sale-recorded toast after the entry redirect", async () => {
    mockProfile();
    mockDetail();
    renderPage("created=1");

    expect(await screen.findByText("Sale recorded")).toBeInTheDocument();
    expect(await findSaleHeading()).toBeInTheDocument();
  });

  it("keeps cost hidden for Staff even if the payload accidentally includes it", async () => {
    mockStaffProfile();
    mockDetail(SALE_DETAIL);
    renderPage();
    await findSaleHeading();

    expect(screen.queryByText("Total cost")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross margin")).not.toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Items sold on RC-000174" });
    expect(
      within(table).queryByRole("columnheader", { name: "Unit cost" }),
    ).not.toBeInTheDocument();
  });
});

describe("sale detail — void flow", () => {
  it("voids with a reason, updates the page and posts the trimmed reason", async () => {
    mockProfile();
    let current: SaleDetail = SALE_DETAIL;
    let postedReason: string | null = null;

    server.use(
      http.get(`${SALES_URL}/${SALE_DETAIL.id}`, () => HttpResponse.json({ data: current })),
      http.post(`${SALES_URL}/${SALE_DETAIL.id}/void`, async ({ request }) => {
        postedReason = ((await request.json()) as { reason: string }).reason;
        current = SALE_DETAIL_VOID;
        return HttpResponse.json({ data: SALE_DETAIL_VOID });
      }),
    );

    const { dialog, user } = await openVoidDialog();

    expect(within(dialog).getByText(/This restores 3 units to stock/)).toBeInTheDocument();

    const reason = within(dialog).getByLabelText(/Reason/);
    await user.type(reason, "  Wrong quantity entered  ");
    await user.click(within(dialog).getByRole("button", { name: "Void sale" }));

    expect(await screen.findByText("Sale voided")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByTestId("sale-voided-banner")).toHaveTextContent(
      "Wrong quantity entered",
    );
    expect(postedReason).toBe("Wrong quantity entered");
  });

  it("disables the confirm until the reason is 3–300 characters", async () => {
    mockProfile();
    mockDetail();
    const { dialog, user } = await openVoidDialog();

    const confirm = within(dialog).getByRole("button", { name: "Void sale" });
    expect(confirm).toBeDisabled();

    const reason = within(dialog).getByLabelText(/Reason/);
    await user.type(reason, "ab");
    expect(within(dialog).getByText("Add a reason of at least 3 characters.")).toBeInTheDocument();
    expect(confirm).toBeDisabled();

    await user.type(reason, "c");
    expect(confirm).toBeEnabled();
    expect(
      within(dialog).queryByText("Add a reason of at least 3 characters."),
    ).not.toBeInTheDocument();
  });

  it("shows a clear message and refreshes when the sale was already voided", async () => {
    mockProfile();
    let detailCalls = 0;
    server.use(
      http.get(`${SALES_URL}/${SALE_DETAIL.id}`, () => {
        detailCalls += 1;
        return HttpResponse.json({ data: detailCalls === 1 ? SALE_DETAIL : SALE_DETAIL_VOID });
      }),
      http.post(`${SALES_URL}/${SALE_DETAIL.id}/void`, () =>
        errorEnvelope("SALE_ALREADY_VOID", "This sale was already voided.", "req-void"),
      ),
    );

    const { dialog, user } = await openVoidDialog();
    await user.type(within(dialog).getByLabelText(/Reason/), "Wrong quantity");
    await user.click(within(dialog).getByRole("button", { name: "Void sale" }));

    expect(await screen.findByText("This sale was already voided.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByTestId("sale-voided-banner")).toBeInTheDocument();
  });

  it("keeps the dialog open and explains an archived product", async () => {
    mockProfile();
    mockDetail();
    const { dialog, user } = await openVoidDialog();

    server.use(
      http.post(VOID_URL, () =>
        errorEnvelope("PRODUCT_ARCHIVED", "One or more products are archived.", "req-archived"),
      ),
    );

    await user.type(within(dialog).getByLabelText(/Reason/), "Wrong quantity");
    await user.click(within(dialog).getByRole("button", { name: "Void sale" }));

    expect(
      await within(dialog).findByText(/This sale contains archived products/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Request ID: req-archived/)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Reason/)).toHaveValue("Wrong quantity");
  });

  it("keeps the dialog open on a network error so the Owner can retry", async () => {
    mockProfile();
    mockDetail();
    const { dialog, user } = await openVoidDialog();

    server.use(
      http.post(VOID_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "The ledger is unavailable.",
              request_id: "req-500",
            },
          },
          { status: 500 },
        ),
      ),
    );

    await user.type(within(dialog).getByLabelText(/Reason/), "Wrong quantity");
    await user.click(within(dialog).getByRole("button", { name: "Void sale" }));

    expect(await within(dialog).findByText("The ledger is unavailable.")).toBeInTheDocument();
    expect(within(dialog).getByText(/Request ID: req-500/)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it("opens the void dialog from the list deep link for the Owner only", async () => {
    mockProfile();
    mockDetail();
    renderPage("action=void");

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Void sale RC-000174?" })).toBeInTheDocument();
  });

  it("ignores the void deep link for Staff", async () => {
    mockStaffProfile();
    mockDetail(staffSaleDetail());
    renderPage("action=void");

    await findSaleHeading();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Void sale" })).not.toBeInTheDocument();
  });
});

describe("sale detail — states", () => {
  it("shows a loading skeleton while the profile and sale load", async () => {
    mockProfile();
    mockDetail();
    renderPage();

    expect(screen.getByTestId("sale-detail-loading")).toBeInTheDocument();
    expect(await findSaleHeading()).toBeInTheDocument();
    expect(screen.queryByTestId("sale-detail-loading")).not.toBeInTheDocument();
  });

  it("shows a not-found state with a way back", async () => {
    mockProfile();
    server.use(
      http.get(`${SALES_URL}/${SALE_DETAIL.id}`, () =>
        errorEnvelope("NOT_FOUND", "Sale not found.", "req-404"),
      ),
    );
    renderPage();

    expect(await screen.findByRole("heading", { name: "Sale not found" })).toBeInTheDocument();
    expect(screen.getByTestId("sale-detail-not-found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sales" })).toHaveAttribute("href", "/sales");
  });

  it("treats a malformed sale id as not found without a request", async () => {
    mockProfile();
    navigationMockState.pathname = "/sales/not-a-sale";
    navigationMockState.searchParams = new URLSearchParams();
    const fake = createFakeSupabase(createTestSession());

    renderWithAuth(<SaleDetailPage saleId="not-a-sale" />, { client: fake.client });

    expect(await screen.findByTestId("sale-detail-not-found")).toBeInTheDocument();
  });

  it("shows an error card with the request ID and retries", async () => {
    mockProfile();
    let calls = 0;
    server.use(
      http.get(`${SALES_URL}/${SALE_DETAIL.id}`, () => {
        calls += 1;

        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "Boom.",
                request_id: "req-500",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json({ data: SALE_DETAIL });
      }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Couldn't load this sale")).toBeInTheDocument();
    expect(screen.getByText("req-500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await findSaleHeading()).toBeInTheDocument();
  });
});
