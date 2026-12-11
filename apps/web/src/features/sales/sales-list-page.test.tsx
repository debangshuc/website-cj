import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  PAYMENT_BANK,
  PAYMENT_CARD,
  PAYMENT_UPI,
  PRODUCT_TOTE,
  SALE_A,
  SALE_B,
  SALE_VOID,
  salesListResponse,
} from "@/test/sales-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { AuthProfile } from "@/features/auth/types";
import { SalesListPage } from "./sales-list-page";
import { addDays, defaultRange, istToday } from "./dates";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const SALES_URL = `${API_BASE}/sales`;
const PAYMENTS_URL = `${API_BASE}/payment-methods`;
const META_URL = `${API_BASE}/meta`;
const PRODUCTS_URL = `${API_BASE}/products`;
const PRODUCT_DETAIL_URL = `${PRODUCTS_URL}/${PRODUCT_TOTE.id}`;

const TODAY = istToday();
const DEFAULT_RANGE = defaultRange(TODAY);

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function mockStaffProfile() {
  mockProfile(
    createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
  );
}

function mockOwnerPayments() {
  server.use(
    http.get(PAYMENTS_URL, () =>
      HttpResponse.json({ data: [PAYMENT_UPI, PAYMENT_CARD, PAYMENT_BANK] }),
    ),
  );
}

function mockStaffMeta() {
  server.use(
    http.get(META_URL, () =>
      HttpResponse.json({ data: { payment_methods: [PAYMENT_UPI, PAYMENT_CARD] } }),
    ),
  );
}

function mockSales(response = salesListResponse([SALE_A, SALE_B, SALE_VOID])) {
  server.use(http.get(SALES_URL, () => HttpResponse.json(response)));
}

function mockProductSearch(products = [PRODUCT_TOTE]) {
  server.use(
    http.get(PRODUCTS_URL, () =>
      HttpResponse.json({
        data: products,
        meta: { page: 1, page_size: 20, total: products.length, total_pages: 1 },
        summary: {
          total_products: products.length,
          in_stock: products.length,
          low_stock: 0,
          out_of_stock: 0,
          inventory_value_paise: 0,
        },
      }),
    ),
    http.get(PRODUCT_DETAIL_URL, () => HttpResponse.json({ data: PRODUCT_TOTE })),
  );
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SalesListPage />, { client: fake.client });
}

async function findTable() {
  return screen.findByRole("table", { name: "Sales" });
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  navigationMockState.pathname = "/sales";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("sales list — Owner", () => {
  it("shows role-aware columns, formatted money and the filtered summary", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales();
    renderPage();

    const table = await findTable();
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Sale", "Customer", "Items", "Payment", "Total", "Profit", "Status", "Actions"]);

    const first = within(table).getByRole("row", { name: /RC-000174/ });
    expect(within(first).getByText("A. Sharma")).toBeInTheDocument();
    expect(within(first).getByText("98765 43210")).toBeInTheDocument();
    expect(within(first).getByText("3 items · 4 units")).toBeInTheDocument();
    expect(within(first).getByText("UPI")).toBeInTheDocument();
    expect(within(first).getByText("₹2,499.00")).toBeInTheDocument();
    expect(within(first).getByText("₹1,120.00")).toBeInTheDocument();
    expect(within(first).getByText("Completed")).toBeInTheDocument();
    expect(within(first).getByRole("link", { name: "RC-000174" })).toHaveAttribute(
      "href",
      `/sales/${SALE_A.id}`,
    );

    const walkIn = within(table).getByRole("row", { name: /RC-000173/ });
    expect(within(walkIn).getByText("Walk-in")).toBeInTheDocument();
    expect(within(walkIn).getByText("1 item · 1 unit")).toBeInTheDocument();

    const voided = within(table).getByRole("row", { name: /RC-000172/ });
    expect(within(voided).getByText("Voided")).toBeInTheDocument();
    expect(within(voided).getByText("-₹120.00")).toBeInTheDocument();

    expect(screen.getByText(/174 sales/)).toBeInTheDocument();
    expect(screen.getByText("612")).toBeInTheDocument();
    expect(screen.getByText("₹1,84,250.00")).toBeInTheDocument();
    expect(screen.getByText("₹75,830.00")).toBeInTheDocument();
    expect(screen.getAllByText("Last 30 days").length).toBeGreaterThan(0);

    expect(screen.getByRole("link", { name: "Record sale" })).toHaveAttribute("href", "/sales/new");
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  });

  it("keeps the table on desktop and stacked cards on mobile", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales();
    renderPage();

    await findTable();
    expect(screen.getByTestId("sales-table-view")).toHaveClass("hidden", "md:block");

    const cards = screen.getByTestId("sales-card-view");
    expect(cards).toHaveClass("md:hidden");
    expect(within(cards).getByText("RC-000174")).toBeInTheDocument();
    expect(within(cards).getAllByText(/Profit/).length).toBeGreaterThan(0);
    expect(within(cards).getByRole("link", { name: /View sale RC-000174/ })).toHaveAttribute(
      "href",
      `/sales/${SALE_A.id}`,
    );
  });

  it("sorts from the table headers with aria-sort", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales();
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    await user.click(within(table).getByRole("button", { name: "Total" }));

    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?sort=total_desc", {
      scroll: false,
    });
    await waitFor(() =>
      expect(within(table).getByRole("columnheader", { name: "Total" })).toHaveAttribute(
        "aria-sort",
        "descending",
      ),
    );

    await user.click(within(table).getByRole("button", { name: "Profit" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?sort=profit_desc", {
      scroll: false,
    });

    await user.click(within(table).getByRole("button", { name: "Sale" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?sort=sold_at_asc", {
      scroll: false,
    });
  });

  it("offers View, Download receipt and Owner-only Void row actions", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales();
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    await user.click(within(table).getByRole("button", { name: "Actions for RC-000174" }));
    let menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "View details" }));
    expect(routerMock.push).toHaveBeenCalledWith(`/sales/${SALE_A.id}`);

    await user.click(within(table).getByRole("button", { name: "Actions for RC-000174" }));
    menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "Download receipt" }));
    expect(routerMock.push).toHaveBeenCalledWith(`/sales/${SALE_A.id}?action=receipt`);

    await user.click(within(table).getByRole("button", { name: "Actions for RC-000174" }));
    menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "Void sale" }));
    expect(routerMock.push).toHaveBeenCalledWith(`/sales/${SALE_A.id}?action=void`);

    await user.click(within(table).getByRole("button", { name: "Actions for RC-000172" }));
    menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: "Void sale" })).not.toBeInTheDocument();
  });
});

describe("sales list — Staff redaction", () => {
  it("hides profit, revenue, export and the void action", async () => {
    mockStaffProfile();
    mockStaffMeta();
    mockSales(salesListResponse([SALE_A, SALE_B], { staff: true }));
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Sale", "Customer", "Items", "Payment", "Total", "Status", "Actions"]);

    expect(screen.queryByText("Profit")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
    expect(screen.queryByText("Revenue")).not.toBeInTheDocument();
    expect(screen.queryByText("₹1,84,250.00")).not.toBeInTheDocument();
    expect(screen.queryByText("₹1,120.00")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();

    expect(within(table).getByText("₹2,499.00")).toBeInTheDocument();
    expect(screen.getByText("612")).toBeInTheDocument();

    await user.click(within(table).getByRole("button", { name: "Actions for RC-000174" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "View details" })).toBeEnabled();
    expect(within(menu).getByRole("menuitem", { name: "Download receipt" })).toBeEnabled();
    expect(within(menu).queryByRole("menuitem", { name: "Void sale" })).not.toBeInTheDocument();

    const cards = screen.getByTestId("sales-card-view");
    expect(within(cards).queryByText(/Profit/)).not.toBeInTheDocument();
  });

  it("does not offer the profit sort and sanitises a hand-edited URL", async () => {
    navigationMockState.searchParams = new URLSearchParams("sort=profit_desc&page=2");
    const requested: URL[] = [];
    mockStaffProfile();
    mockStaffMeta();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(salesListResponse([SALE_A], { staff: true }));
      }),
    );
    const user = userEvent.setup();
    renderPage();

    await findTable();
    expect(
      await screen.findByText("Highest profit sorting is only available to the Owner."),
    ).toBeInTheDocument();
    expect(routerMock.replace).toHaveBeenCalledWith("/sales", { scroll: false });

    for (const url of requested) {
      expect(url.searchParams.get("sort")).toBe("sold_at_desc");
      expect(url.searchParams.get("page")).toBe("1");
    }

    await user.click(screen.getByRole("combobox", { name: "Sort" }));
    expect(await screen.findByRole("option", { name: "Highest total" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Highest profit" })).not.toBeInTheDocument();
  });
});

describe("sales list — search and URL filters", () => {
  it("debounces search into one request and resets to page 1", async () => {
    const requested: URL[] = [];
    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    const user = userEvent.setup();
    renderPage();

    await findTable();
    requested.length = 0;

    await user.type(screen.getByRole("searchbox", { name: "Search sales" }), "sharma");

    await waitFor(() => {
      expect(requested.some((url) => url.searchParams.get("q") === "sharma")).toBe(true);
    });

    expect(requested.filter((url) => url.searchParams.has("q"))).toHaveLength(1);
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?q=sharma", { scroll: false });
  });

  it("writes payment, status, product and sort filters into the URL", async () => {
    const requested: URL[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProductSearch();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.click(screen.getByRole("combobox", { name: "Payment" }));
    await user.click(await screen.findByRole("option", { name: "Card" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(`/sales?payment=${PAYMENT_CARD.id}`, {
      scroll: false,
    });

    await user.click(screen.getByRole("combobox", { name: "Status" }));
    await user.click(await screen.findByRole("option", { name: "Voided" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      `/sales?payment=${PAYMENT_CARD.id}&status=void`,
      { scroll: false },
    );

    await user.click(screen.getByRole("combobox", { name: "Product" }));
    await user.type(screen.getByRole("combobox", { name: "Product" }), "tote");
    const option = await screen.findByRole("option", { name: /Chibi Tote Bag/ });
    await user.click(option);
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      `/sales?payment=${PAYMENT_CARD.id}&status=void&product=${PRODUCT_TOTE.id}`,
      { scroll: false },
    );

    await user.click(screen.getByRole("combobox", { name: "Sort" }));
    await user.click(await screen.findByRole("option", { name: "Highest total" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      `/sales?payment=${PAYMENT_CARD.id}&status=void&product=${PRODUCT_TOTE.id}&sort=total_desc`,
      { scroll: false },
    );

    await waitFor(() => {
      const last = requested.at(-1);
      expect(last?.searchParams.get("payment")).toBe(PAYMENT_CARD.id);
      expect(last?.searchParams.get("status")).toBe("void");
      expect(last?.searchParams.get("product")).toBe(PRODUCT_TOTE.id);
      expect(last?.searchParams.get("sort")).toBe("total_desc");
      expect(last?.searchParams.get("page")).toBe("1");
    });
  });

  it("offers inactive payment methods to the Owner and resolves a deep-linked product", async () => {
    navigationMockState.searchParams = new URLSearchParams(`product=${PRODUCT_TOTE.id}`);
    mockProfile();
    mockOwnerPayments();
    mockProductSearch();
    mockSales(salesListResponse([SALE_A]));
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Product" })).toHaveValue("Chibi Tote Bag"),
    );

    await user.click(screen.getByRole("combobox", { name: "Payment" }));
    expect(
      await screen.findByRole("option", { name: "Bank transfer (inactive)" }),
    ).toBeInTheDocument();
  });

  it("applies date presets and custom ranges and blocks future dates", async () => {
    const requested: URL[] = [];
    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.click(screen.getByRole("combobox", { name: "Date range" }));
    await user.click(await screen.findByRole("option", { name: "Today" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(`/sales?from=${TODAY}&to=${TODAY}`, {
      scroll: false,
    });

    await waitFor(() => expect(requested.at(-1)?.searchParams.get("from")).toBe(TODAY));

    await user.click(screen.getByRole("combobox", { name: "Date range" }));
    await user.click(await screen.findByRole("option", { name: "Custom" }));

    const customFrom = addDays(TODAY, -5);
    const customTo = addDays(TODAY, -2);
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: customFrom } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: customTo } });

    expect(routerMock.replace).toHaveBeenLastCalledWith(
      `/sales?from=${customFrom}&to=${customTo}`,
      { scroll: false },
    );

    fireEvent.change(screen.getByLabelText("To date"), {
      target: { value: addDays(TODAY, 1) },
    });
    expect(screen.getByText("Future dates aren't available.")).toBeInTheDocument();
  });

  it("resets to page 1 on filter changes and writes page size", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales(salesListResponse([SALE_A], { meta: { total: 174, total_pages: 7 } }));
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?page=2", { scroll: false });

    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "50 per page" }));
    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?size=50", {
        scroll: false,
      }),
    );

    await user.click(screen.getByRole("combobox", { name: "Status" }));
    await user.click(await screen.findByRole("option", { name: "Completed" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales?status=completed&size=50", {
      scroll: false,
    });
  });

  it("clears every filter back to the default state", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales(salesListResponse([SALE_A]));
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.click(screen.getByRole("combobox", { name: "Status" }));
    await user.click(await screen.findByRole("option", { name: "Voided" }));
    const clearButtons = screen.getAllByRole("button", { name: "Clear filters" });
    await user.click(clearButtons[clearButtons.length - 1]);

    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales", { scroll: false });
  });

  it("falls back from an invalid UUID filter with a notice", async () => {
    navigationMockState.searchParams = new URLSearchParams("product=not-a-uuid");
    const requested: URL[] = [];
    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    renderPage();

    await findTable();
    expect(
      screen.getByText("That product filter isn't available. Showing all products."),
    ).toBeInTheDocument();
    expect(requested[0].searchParams.get("product")).toBeNull();
  });
});

describe("sales list — states", () => {
  it("shows a six-row skeleton, then the rows", async () => {
    let resolveRequest: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveRequest = resolve;
    });

    mockProfile();
    mockOwnerPayments();
    server.use(http.get(SALES_URL, () => pending));
    renderPage();

    expect(await screen.findByTestId("sales-loading")).toBeInTheDocument();
    expect(screen.getByText("Loading sales")).toBeInTheDocument();

    resolveRequest(HttpResponse.json(salesListResponse([SALE_A])));
    expect(await findTable()).toBeInTheDocument();
    expect(screen.getAllByText("RC-000174").length).toBeGreaterThan(0);
  });

  it("keeps the previous rows visible while a filtered refetch is in flight", async () => {
    let resolveSecond: (response: Response) => void = () => {};
    const second = new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });

    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        const url = new URL(request.url);

        if (url.searchParams.get("q")) {
          return second;
        }

        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.type(screen.getByRole("searchbox", { name: "Search sales" }), "tote");
    await waitFor(() => expect(screen.getByTestId("sales-refetch-bar")).toBeInTheDocument());
    expect(
      within(screen.getByTestId("sales-table-view")).getByText("RC-000174"),
    ).toBeInTheDocument();

    resolveSecond(HttpResponse.json(salesListResponse([SALE_B])));
    await waitFor(() =>
      expect(
        within(screen.getByTestId("sales-table-view")).getByText("RC-000173"),
      ).toBeInTheDocument(),
    );
  });

  it("shows the first-sale empty state", async () => {
    mockProfile();
    mockOwnerPayments();
    mockSales(
      salesListResponse([], {
        meta: { total: 0, total_pages: 0 },
        summary: {
          sales_count: 0,
          units_count: 0,
          revenue_paise: 0,
          gross_profit_paise: 0,
        },
      }),
    );
    renderPage();

    expect(await screen.findByText("No sales recorded yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Record your first sale" })).toHaveAttribute(
      "href",
      "/sales/new",
    );
  });

  it("shows no-sales-in-period and clear-dates copy", async () => {
    const from = addDays(TODAY, -40);
    const to = addDays(TODAY, -31);
    navigationMockState.searchParams = new URLSearchParams(`from=${from}&to=${to}`);
    mockProfile();
    mockOwnerPayments();
    mockSales(salesListResponse([], { meta: { total: 0, total_pages: 0 } }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("No sales in this period")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear dates" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales", { scroll: false });
  });

  it("shows no-matches copy for filters and clears them", async () => {
    navigationMockState.searchParams = new URLSearchParams("q=zzz");
    mockProfile();
    mockOwnerPayments();
    mockSales(salesListResponse([], { meta: { total: 0, total_pages: 0 } }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("No sales match your filters")).toBeInTheDocument();
    const clearButtons = screen.getAllByRole("button", { name: "Clear filters" });
    await user.click(clearButtons[clearButtons.length - 1]);
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales", { scroll: false });
  });

  it("shows an out-of-range page state with a first-page action", async () => {
    navigationMockState.searchParams = new URLSearchParams("page=9");
    mockProfile();
    mockOwnerPayments();
    mockSales(salesListResponse([], { meta: { page: 9, total: 174, total_pages: 7 } }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("No sales on this page")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to first page" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/sales", { scroll: false });
  });

  it("shows an error card with the request ID and retries", async () => {
    let calls = 0;
    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(SALES_URL, () => {
        calls += 1;

        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The sales ledger is unavailable.",
                request_id: "req-sales-500",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Couldn't load sales")).toBeInTheDocument();
    expect(screen.getByText("The sales ledger is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-sales-500")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search sales" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await findTable()).toBeInTheDocument();
  });

  it("sends the default IST range to the API", async () => {
    const requested: URL[] = [];
    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(SALES_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(salesListResponse([SALE_A]));
      }),
    );
    renderPage();
    await findTable();

    const first = requested[0];
    expect(first.searchParams.get("from")).toBe(DEFAULT_RANGE.from);
    expect(first.searchParams.get("to")).toBe(DEFAULT_RANGE.to);
    expect(first.searchParams.get("status")).toBeNull();
    expect(first.searchParams.get("sort")).toBe("sold_at_desc");
    expect(first.searchParams.get("page_size")).toBe("25");
  });
});
