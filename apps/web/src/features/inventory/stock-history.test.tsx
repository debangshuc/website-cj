import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  TOTE,
  makeMovement,
  makeProduct,
  makeSaleLine,
  movementListResponse,
  salesListResponse,
  staffProduct,
} from "@/test/inventory-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { ProductDetailPage } from "./product-detail-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PRODUCTS_URL = `${API_BASE}/products`;

const MOVEMENTS = [
  makeMovement({
    id: "movement-stock-in",
    movement_type: "stock_in",
    quantity_delta: 24,
    balance_after: 42,
    unit_cost_paise: 18000,
    note: "Invoice 2026-114",
    created_at: "2026-12-11T09:30:00Z",
  }),
  makeMovement({
    id: "movement-adjustment",
    movement_type: "adjustment",
    quantity_delta: -2,
    balance_after: 40,
    reason: "damage",
    note: "Torn handle",
    created_at: "2026-12-11T08:00:00Z",
  }),
  makeMovement({
    id: "movement-sale",
    movement_type: "sale",
    quantity_delta: -2,
    balance_after: 38,
    sale_id: "sale-abc",
    sale_code: "RC-000174",
    created_at: "2026-12-11T07:00:00Z",
  }),
  makeMovement({
    id: "movement-void",
    movement_type: "void",
    quantity_delta: 2,
    balance_after: 40,
    sale_id: "sale-abc",
    sale_code: "RC-000174",
    created_at: "2026-12-11T06:00:00Z",
  }),
];

const SALE_LINES = [
  makeSaleLine({
    id: "line-1",
    sale_id: "sale-abc",
    sale_code: "RC-000174",
    sold_at: "2026-12-11T07:00:00Z",
    quantity: 2,
    unit_price_paise: 39900,
    line_total_paise: 79800,
    unit_cost_paise: 18000,
    line_cost_paise: 36000,
    line_profit_paise: 43800,
  }),
  makeSaleLine({
    id: "line-2",
    sale_id: "sale-void",
    sale_code: "RC-000175",
    sold_at: "2026-12-10T07:00:00Z",
    quantity: 1,
    unit_price_paise: 39900,
    line_total_paise: 39900,
    unit_cost_paise: 18000,
    line_cost_paise: 18000,
    line_profit_paise: 21900,
    status: "void",
  }),
];

function detailUrl(id: string): string {
  return `${PRODUCTS_URL}/${id}`;
}

function mockProfile(role: "owner" | "staff" = "owner") {
  server.use(
    http.get(ME_URL, () =>
      HttpResponse.json({
        data: createTestProfile(
          role === "staff"
            ? { role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }
            : {},
        ),
      }),
    ),
  );
}

function mockDetail(product = TOTE, staff = false) {
  server.use(
    http.get(detailUrl(product.id), () =>
      HttpResponse.json({ data: staff ? staffProduct(product) : product }),
    ),
  );
}

function mockHistory(movements = MOVEMENTS, lines = SALE_LINES, options: { staff?: boolean } = {}) {
  server.use(
    http.get(`${detailUrl(TOTE.id)}/movements`, () =>
      HttpResponse.json(movementListResponse(movements, { staff: options.staff })),
    ),
    http.get(`${detailUrl(TOTE.id)}/sales`, () =>
      HttpResponse.json(salesListResponse(lines, { staff: options.staff })),
    ),
  );
}

function renderDetail() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<ProductDetailPage productId={TOTE.id} />, { client: fake.client });
}

async function stockTable() {
  return screen.findByTestId("stock-history-table");
}

async function salesTable() {
  return screen.findByTestId("sales-history-table");
}

beforeEach(() => {
  navigationMockState.pathname = `/inventory/${TOTE.id}`;
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("stock history tab", () => {
  it("shows deltas, balances, readable reasons, sale links and Owner unit cost", async () => {
    mockProfile();
    mockDetail();
    mockHistory();

    renderDetail();
    const table = await stockTable();

    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Date", "Type", "Change", "Balance after", "Reason/Note", "By", "Unit cost"]);

    for (const label of ["Stock in", "Adjustment", "Sale", "Void"]) {
      expect(within(table).getByText(label)).toBeInTheDocument();
    }

    expect(within(table).getByText("+24")).toBeInTheDocument();
    expect(within(table).getAllByText("-2").length).toBeGreaterThan(0);
    expect(within(table).getByText("+2")).toBeInTheDocument();
    expect(within(table).getByText("Damage")).toBeInTheDocument();
    expect(within(table).getByText("Torn handle")).toBeInTheDocument();
    expect(within(table).getByText("Invoice 2026-114")).toBeInTheDocument();
    expect(within(table).getAllByText("42").length).toBeGreaterThan(0);
    expect(within(table).getByText("₹180.00")).toBeInTheDocument();

    const saleLinks = within(table).getAllByRole("link", { name: "RC-000174" });
    expect(saleLinks.length).toBeGreaterThan(0);
    expect(saleLinks[0]).toHaveAttribute("href", "/sales/sale-abc");
  });

  it("hides unit cost from Staff while keeping sale links", async () => {
    mockProfile("staff");
    mockDetail(TOTE, true);
    mockHistory(MOVEMENTS, SALE_LINES, { staff: true });

    renderDetail();
    const table = await stockTable();

    expect(within(table).queryByText("Unit cost")).not.toBeInTheDocument();
    expect(within(table).queryByText("₹180.00")).not.toBeInTheDocument();
    expect(within(table).getAllByRole("link", { name: "RC-000174" }).length).toBeGreaterThan(0);
  });

  it("warns when the latest movement balance disagrees with the product", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 41 });
    mockProfile();
    mockDetail(product);
    mockHistory();

    renderDetail();

    expect(
      await screen.findByText("The movement ledger and stored stock disagree."),
    ).toBeInTheDocument();
    expect(screen.getByText(/latest movement says 42 units/)).toBeInTheDocument();
    expect(screen.getByText(/product record says 41/)).toBeInTheDocument();
  });

  it("paginates newest-first and loads the next page", async () => {
    const movementRows = Array.from({ length: 26 }, (_, index) =>
      makeMovement({
        id: `movement-${index}`,
        movement_type: "adjustment",
        quantity_delta: index % 2 === 0 ? 1 : -1,
        balance_after: 100 - index,
        reason: "count_correction",
        note: `Count ${index}`,
        created_at: `2026-12-${String(11 - Math.floor(index / 10)).padStart(2, "0")}T09:${String(
          59 - (index % 10),
        ).padStart(2, "0")}:00Z`,
      }),
    );
    const requestedPages: string[] = [];

    mockProfile();
    mockDetail();
    mockHistory([], []);
    server.use(
      http.get(`${detailUrl(TOTE.id)}/movements`, ({ request }) => {
        const url = new URL(request.url);
        const page = url.searchParams.get("page") ?? "1";
        requestedPages.push(page);
        const start = (Number(page) - 1) * 25;
        return HttpResponse.json(
          movementListResponse(movementRows.slice(start, start + 25), {
            meta: { page: Number(page), page_size: 25, total: 26, total_pages: 2 },
          }),
        );
      }),
    );

    const user = userEvent.setup();
    renderDetail();
    const table = await stockTable();
    expect(within(table).getByText("Count 0")).toBeInTheDocument();
    expect(within(table).queryByText("Count 25")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(await within(table).findByText("Count 25")).toBeInTheDocument();
    expect(requestedPages).toContain("2");
    expect(screen.getByText("26–26 of 26")).toBeInTheDocument();
  });

  it("shows skeletons, then an inline error with a working retry", async () => {
    let attempts = 0;
    let resolve: (response: Response) => void = () => {};
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });

    mockProfile();
    mockDetail();
    mockHistory([], []);
    server.use(
      http.get(`${detailUrl(TOTE.id)}/movements`, () => {
        attempts += 1;
        if (attempts === 1) {
          return pending;
        }
        return HttpResponse.json(movementListResponse(MOVEMENTS));
      }),
    );

    const user = userEvent.setup();
    renderDetail();

    expect(await screen.findByTestId("history-loading")).toBeInTheDocument();
    resolve(
      HttpResponse.json(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "The ledger is unavailable.",
            request_id: "req-ledger-500",
          },
        },
        { status: 500 },
      ),
    );

    expect(await screen.findByText("Couldn't load stock history")).toBeInTheDocument();
    expect(screen.getByText("The ledger is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-ledger-500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    const table = await stockTable();
    expect(within(table).getByText("Invoice 2026-114")).toBeInTheDocument();
    expect(attempts).toBe(2);
  });
});

describe("sales history tab", () => {
  beforeEach(() => {
    navigationMockState.searchParams = new URLSearchParams("tab=sales");
  });

  it("shows Owner cost and profit columns, statuses and sale links", async () => {
    mockProfile();
    mockDetail();
    mockHistory();

    renderDetail();
    const table = await salesTable();

    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual([
      "Sale code",
      "Date",
      "Quantity",
      "Unit price",
      "Line total",
      "Unit cost",
      "Line cost",
      "Line profit",
      "Status",
    ]);

    expect(within(table).getByText("₹798.00")).toBeInTheDocument();
    expect(within(table).getByText("₹360.00")).toBeInTheDocument();
    expect(within(table).getByText("₹438.00")).toBeInTheDocument();
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("Voided")).toBeInTheDocument();

    const link = within(table).getByRole("link", { name: "RC-000174" });
    expect(link).toHaveAttribute("href", "/sales/sale-abc");
  });

  it("hides cost and profit from Staff", async () => {
    mockProfile("staff");
    mockDetail(TOTE, true);
    mockHistory(MOVEMENTS, SALE_LINES, { staff: true });

    renderDetail();
    const table = await salesTable();

    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Sale code", "Date", "Quantity", "Unit price", "Line total", "Status"]);
    expect(within(table).queryByText("Unit cost")).not.toBeInTheDocument();
    expect(within(table).queryByText("Line profit")).not.toBeInTheDocument();
    expect(within(table).queryByText("₹180.00")).not.toBeInTheDocument();
    expect(within(table).getByText("₹798.00")).toBeInTheDocument();
  });

  it("paginates sale lines", async () => {
    const lines = Array.from({ length: 26 }, (_, index) =>
      makeSaleLine({
        id: `line-${index}`,
        sale_id: `sale-${index}`,
        sale_code: `RC-${String(index).padStart(6, "0")}`,
        quantity: 1,
        unit_price_paise: 10000 + index,
        line_total_paise: 10000 + index,
      }),
    );
    const requestedPages: string[] = [];

    mockProfile();
    mockDetail();
    mockHistory(MOVEMENTS, []);
    server.use(
      http.get(`${detailUrl(TOTE.id)}/sales`, ({ request }) => {
        const url = new URL(request.url);
        const page = url.searchParams.get("page") ?? "1";
        requestedPages.push(page);
        const start = (Number(page) - 1) * 25;
        return HttpResponse.json(
          salesListResponse(lines.slice(start, start + 25), {
            meta: { page: Number(page), page_size: 25, total: 26, total_pages: 2 },
          }),
        );
      }),
    );

    const user = userEvent.setup();
    renderDetail();
    const table = await salesTable();
    expect(within(table).getByText("RC-000000")).toBeInTheDocument();
    expect(within(table).queryByText("RC-000025")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));

    expect(await within(table).findByText("RC-000025")).toBeInTheDocument();
    expect(requestedPages).toContain("2");
  });

  it("explains when the sales history endpoint is not available yet", async () => {
    mockProfile();
    mockDetail();
    server.use(
      http.get(`${detailUrl(TOTE.id)}/movements`, () =>
        HttpResponse.json(movementListResponse([])),
      ),
      http.get(`${detailUrl(TOTE.id)}/sales`, () =>
        HttpResponse.json(
          { error: { code: "NOT_FOUND", message: "Not found.", request_id: "req-sales-404" } },
          { status: 404 },
        ),
      ),
    );

    renderDetail();

    expect(await screen.findByText("Sales history isn't available yet.")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByText(
          "Sales history will appear here once the sales history endpoint is enabled.",
        ),
      ).toBeInTheDocument(),
    );
  });
});
