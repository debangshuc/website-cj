import { HttpResponse, delay, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  DASHBOARD_PRODUCT_PIN,
  DASHBOARD_PRODUCT_TOTE,
  DASHBOARD_RECENT_SALE,
  emptyDashboard,
  noSalesDashboard,
  ownerDashboard,
  staffDashboard,
} from "@/test/dashboard-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { DashboardPage } from "./dashboard-page";
import { addDays, formatRangeLabel, istToday } from "./dates";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const DASHBOARD_URL = `${API_BASE}/dashboard`;
const TODAY = istToday();
const DEFAULT_FROM = addDays(TODAY, -29);
const DEFAULT_LABEL = formatRangeLabel(DEFAULT_FROM, TODAY);

function mockProfile(staff = false) {
  server.use(
    http.get(ME_URL, () =>
      HttpResponse.json({
        data: createTestProfile(
          staff ? { role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" } : {},
        ),
      }),
    ),
  );
}

function mockDashboard(data = ownerDashboard(), onRequest?: (url: URL) => void, responseDelay = 0) {
  server.use(
    http.get(DASHBOARD_URL, async ({ request }) => {
      onRequest?.(new URL(request.url));

      if (responseDelay > 0) {
        await delay(responseDelay);
      }

      return HttpResponse.json({ data });
    }),
  );
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<DashboardPage />, { client: fake.client });
}

function sectionFor(name: string): HTMLElement {
  const heading = screen.getByRole("heading", { name });
  const section = heading.closest("section");

  if (!section) {
    throw new Error(`No section around ${name}`);
  }

  return section;
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  navigationMockState.pathname = "/";
  navigationMockState.searchParams = new URLSearchParams();
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
});

describe("dashboard — Owner", () => {
  it("keeps the FND-06 invite welcome message", async () => {
    window.history.replaceState({}, "", "/?welcome=1");
    mockProfile();
    mockDashboard();
    renderPage();

    await screen.findByText("₹1.84L");
    expect(screen.getByText("Welcome to Retro Chibi Inventory.")).toBeInTheDocument();
  });

  it("renders financial KPIs, current inventory, chart, alerts and lists", async () => {
    mockProfile();
    mockDashboard();
    renderPage();

    await screen.findByText("₹1.84L");

    const kpis = screen.getByTestId("owner-kpis");
    expect(within(kpis).getByText("Revenue")).toBeInTheDocument();
    expect(within(kpis).getByText("Gross profit")).toBeInTheDocument();
    expect(within(kpis).getByText("Gross margin")).toBeInTheDocument();
    expect(within(kpis).getByText("Inventory value (current)")).toBeInTheDocument();
    expect(within(kpis).getByText("+12.4%")).toBeInTheDocument();
    expect(within(kpis).getByText("+9.8%")).toBeInTheDocument();
    expect(within(kpis).getByText("COGS ₹1,08,420.00")).toBeInTheDocument();
    expect(within(kpis).getByText("₹75,830.00")).toBeInTheDocument();
    expect(within(kpis).getByText("41.2%")).toBeInTheDocument();
    expect(within(kpis).getByText("₹52,340.00")).toBeInTheDocument();
    expect(within(kpis).getByRole("link", { name: /Inventory value/ })).toHaveAttribute(
      "href",
      "/inventory",
    );

    const inventory = sectionFor("Current inventory");
    expect(within(inventory).getByRole("link", { name: /Products/ })).toHaveAttribute(
      "href",
      "/inventory",
    );
    expect(within(inventory).getByRole("link", { name: /Low stock/ })).toHaveAttribute(
      "href",
      "/inventory?stock=low",
    );
    expect(within(inventory).getByRole("link", { name: /Out of stock/ })).toHaveAttribute(
      "href",
      "/inventory?stock=out",
    );
    expect(within(inventory).getByText("2,841")).toBeInTheDocument();

    const chart = screen.getByRole("figure");
    expect(
      within(chart).getByRole("heading", { level: 2, name: "Sales performance" }),
    ).toBeInTheDocument();
    expect(within(chart).getByText("Revenue", { selector: "li" })).toBeInTheDocument();
    expect(within(chart).getByText("Gross profit", { selector: "li" })).toBeInTheDocument();
    expect(
      within(chart).getByText(
        "Revenue was ₹1,84,250.00 and gross profit ₹75,830.00 across 174 sales.",
      ),
    ).toBeInTheDocument();
    expect(
      within(chart).getByRole("table", { name: "Sales performance data" }),
    ).toBeInTheDocument();
    const granularity = within(chart).getByRole("group", { name: "Chart granularity" });
    expect(within(granularity).getByRole("button", { name: "Auto" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(granularity).getByRole("button", { name: "Day" })).toBeEnabled();
    expect(within(granularity).getByRole("button", { name: "Month" })).toBeEnabled();
    expect(within(chart).getByText(DEFAULT_LABEL)).toBeInTheDocument();

    const alerts = sectionFor("Low stock alerts");
    expect(within(alerts).getByText(DASHBOARD_PRODUCT_TOTE.name)).toBeInTheDocument();
    expect(within(alerts).getByText("0 units")).toBeInTheDocument();
    expect(within(alerts).getByText(DASHBOARD_PRODUCT_PIN.name)).toBeInTheDocument();
    expect(within(alerts).getByText("2 / 5")).toBeInTheDocument();
    expect(
      within(alerts).getByRole("link", {
        name: `View all 9 items`,
      }),
    ).toHaveAttribute("href", "/inventory?stock=low");
    expect(
      within(alerts).getByRole("link", { name: new RegExp(DASHBOARD_PRODUCT_PIN.name) }),
    ).toHaveAttribute("href", `/inventory/${DASHBOARD_PRODUCT_PIN.id}`);

    const recent = sectionFor("Recent sales");
    expect(within(recent).getByText(DASHBOARD_RECENT_SALE.sale_code)).toBeInTheDocument();
    expect(within(recent).getByText("A. Sharma")).toBeInTheDocument();
    expect(within(recent).getByText("Walk-in")).toBeInTheDocument();
    expect(within(recent).getByText("3 items")).toBeInTheDocument();
    expect(within(recent).getByText("₹2,499.00")).toBeInTheDocument();
    expect(within(recent).getAllByText("Completed")).toHaveLength(2);
    expect(
      within(recent).getByRole("link", { name: new RegExp(DASHBOARD_RECENT_SALE.sale_code) }),
    ).toHaveAttribute("href", `/sales/${DASHBOARD_RECENT_SALE.id}`);

    const best = sectionFor("Best sellers");
    expect(within(best).getByText("84 units")).toBeInTheDocument();
    expect(within(best).getByText("₹33,516.00")).toBeInTheDocument();
    expect(within(best).getByText("52 units")).toBeInTheDocument();
    const metric = within(best).getByRole("group", { name: "Best seller metric" });
    expect(within(metric).getByRole("button", { name: "Units" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    expect(screen.getByText("Last 30 days")).toBeInTheDocument();
    expect(screen.getAllByText(DEFAULT_LABEL).length).toBeGreaterThan(0);
    expect(screen.getByText("Asia/Kolkata")).toBeInTheDocument();
  });

  it("toggles best sellers to revenue order", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("₹1.84L");
    const best = sectionFor("Best sellers");

    await user.click(within(best).getByRole("button", { name: "Revenue" }));

    expect(within(best).getByRole("button", { name: "Revenue" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const rows = within(best).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(DASHBOARD_PRODUCT_TOTE.name);
  });
});

describe("dashboard — Staff", () => {
  it("shows counts, units and bars with no money anywhere", async () => {
    mockProfile(true);
    mockDashboard(staffDashboard());
    renderPage();

    await screen.findByTestId("staff-kpis");

    const kpis = screen.getByTestId("staff-kpis");
    expect(within(kpis).getByText("Products")).toBeInTheDocument();
    expect(within(kpis).getByText("Units in stock")).toBeInTheDocument();
    expect(within(kpis).getByText("Low stock")).toBeInTheDocument();
    expect(within(kpis).getByText("Out of stock")).toBeInTheDocument();
    expect(within(kpis).getAllByText("Current inventory")).toHaveLength(3);
    expect(within(kpis).getByText("2,841")).toBeInTheDocument();

    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
    expect(screen.queryByText("Revenue")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross margin")).not.toBeInTheDocument();
    expect(screen.queryByText(/Inventory value/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Current inventory" })).not.toBeInTheDocument();

    const chart = screen.getByRole("figure");
    expect(
      within(chart).getByRole("heading", { level: 2, name: "Units sold" }),
    ).toBeInTheDocument();
    expect(within(chart).getByText("Units sold", { selector: "li" })).toBeInTheDocument();
    expect(within(chart).getByText("612 units were sold across 174 sales.")).toBeInTheDocument();
    expect(within(chart).getByRole("table", { name: "Units sold data" })).toBeInTheDocument();

    const recent = sectionFor("Recent sales");
    expect(within(recent).queryByText("₹2,499.00")).not.toBeInTheDocument();
    expect(within(recent).queryByText("Total:")).not.toBeInTheDocument();

    const best = sectionFor("Best sellers");
    expect(within(best).getByText("84 units")).toBeInTheDocument();
    expect(within(best).queryByText("₹33,516.00")).not.toBeInTheDocument();
    expect(
      within(best).queryByRole("group", { name: "Best seller metric" }),
    ).not.toBeInTheDocument();

    expect(sectionFor("Low stock alerts")).toBeInTheDocument();
  });

  it("fails closed when a Staff session receives an Owner payload", async () => {
    mockProfile(true);
    mockDashboard(ownerDashboard());
    renderPage();

    await screen.findByTestId("staff-kpis");

    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
    expect(screen.queryByText("Revenue")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
    expect(screen.queryByText(/Inventory value/)).not.toBeInTheDocument();
    expect(screen.getByText("84 units")).toBeInTheDocument();
  });
});

describe("dashboard — date range", () => {
  it("applies a preset, updates the URL and refetches in IST", async () => {
    const urls: URL[] = [];
    mockProfile();
    mockDashboard(ownerDashboard(), (url) => urls.push(url));
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("₹1.84L");
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0].searchParams.get("from")).toBe(DEFAULT_FROM);
    expect(urls[0].searchParams.get("to")).toBe(TODAY);
    expect(urls[0].searchParams.get("compare")).toBe("true");

    await user.click(screen.getByRole("button", { name: /Date range/ }));
    const menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "Today" }));

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith(`/?from=${TODAY}&to=${TODAY}`, {
        scroll: false,
      }),
    );
    await waitFor(() => expect(urls.at(-1)?.searchParams.get("from")).toBe(TODAY));
    expect(urls.at(-1)?.searchParams.get("to")).toBe(TODAY);
    expect(screen.getByText("Showing Today")).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
  });

  it("validates and applies a custom range", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("₹1.84L");
    await user.click(screen.getByRole("button", { name: /Date range/ }));
    await user.click(
      within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Custom range/ }),
    );

    const dialog = await screen.findByRole("dialog", { name: "Custom range" });
    const from = within(dialog).getByLabelText("From");
    const to = within(dialog).getByLabelText("To");

    fireEvent.change(from, { target: { value: TODAY } });
    fireEvent.change(to, { target: { value: addDays(TODAY, -1) } });
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect(
      within(dialog).getByText("The start date must be on or before the end date."),
    ).toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalled();

    const nextFrom = addDays(TODAY, -6);
    fireEvent.change(from, { target: { value: nextFrom } });
    fireEvent.change(to, { target: { value: TODAY } });
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith(`/?from=${nextFrom}&to=${TODAY}`, {
        scroll: false,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Showing a custom date range")).toBeInTheDocument();
  });

  it("clears back to the last 30 days from the empty chart", async () => {
    mockProfile();
    mockDashboard(noSalesDashboard());
    const user = userEvent.setup();
    navigationMockState.searchParams = new URLSearchParams({
      from: addDays(TODAY, -6),
      to: TODAY,
    });
    renderPage();

    await screen.findByRole("button", { name: "Clear dates" });
    await user.click(screen.getByRole("button", { name: "Clear dates" }));

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith(`/?from=${DEFAULT_FROM}&to=${TODAY}`, {
        scroll: false,
      }),
    );
  });

  it("resets and disables finer granularity for longer ranges", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    navigationMockState.searchParams = new URLSearchParams({
      from: addDays(TODAY, -89),
      to: TODAY,
    });
    renderPage();

    await screen.findByText("₹1.84L");
    const granularity = screen.getByRole("group", { name: "Chart granularity" });

    expect(within(granularity).getByRole("button", { name: "Day" })).toBeDisabled();
    expect(within(granularity).getByRole("button", { name: "Week" })).toBeEnabled();
    expect(within(granularity).getByRole("button", { name: "Month" })).toBeEnabled();

    await user.click(within(granularity).getByRole("button", { name: "Month" }));
    expect(within(granularity).getByRole("button", { name: "Month" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("Monthly totals")).toBeInTheDocument();
  });
});

describe("dashboard — states", () => {
  it("shows an error card with the request ID and recovers on retry", async () => {
    mockProfile();
    let failing = true;
    server.use(
      http.get(DASHBOARD_URL, () => {
        if (failing) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The dashboard is temporarily unavailable.",
                request_id: "req-dash-1",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json({ data: ownerDashboard() });
      }),
    );
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Dashboard didn't load");
    expect(screen.getByText("The dashboard is temporarily unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-dash-1")).toBeInTheDocument();

    failing = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    await screen.findByText("₹1.84L");
    expect(screen.queryByText("Dashboard didn't load")).not.toBeInTheDocument();
  });

  it("shows the no-products and no-sales empty states", async () => {
    mockProfile();
    mockDashboard(emptyDashboard());
    renderPage();

    await screen.findByText("No products yet");
    expect(screen.getByRole("link", { name: "Add your first product" })).toHaveAttribute(
      "href",
      "/inventory/new",
    );
    expect(screen.getByText("Everything is stocked.")).toBeInTheDocument();
    expect(screen.getByText("No sales recorded yet.")).toBeInTheDocument();
    expect(screen.getAllByText("No sales in this period.").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No prior data")).toHaveLength(2);

    const kpis = screen.getByTestId("owner-kpis");
    expect(within(kpis).getAllByText("₹0.00")).toHaveLength(3);
    expect(within(kpis).getAllByText("—")).toHaveLength(3);
    expect(within(kpis).getByText("No sales in this period")).toBeInTheDocument();
  });

  it("keeps the chart empty but offers Record a sale when products exist", async () => {
    mockProfile();
    mockDashboard(noSalesDashboard());
    renderPage();

    await screen.findAllByRole("link", { name: "Record a sale" });
    expect(screen.queryByText("No products yet")).not.toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: "Record a sale" })) {
      expect(link).toHaveAttribute("href", "/sales/new");
    }
    expect(screen.getByText(DASHBOARD_PRODUCT_PIN.name)).toBeInTheDocument();
  });

  it("keeps previous data visible with a warm refetch bar", async () => {
    mockProfile();
    let slow = false;
    server.use(
      http.get(DASHBOARD_URL, async () => {
        if (slow) {
          await delay(500);
        }

        return HttpResponse.json({ data: ownerDashboard() });
      }),
    );
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("₹1.84L");
    slow = true;
    await user.click(screen.getByRole("button", { name: "Refresh dashboard" }));

    expect(await screen.findByTestId("dashboard-refetch-bar")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId("dashboard-refetch-bar")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("₹1.84L")).toBeInTheDocument();
  });

  it("explains a cold start while the skeleton is waiting", async () => {
    mockProfile();
    mockDashboard(ownerDashboard(), undefined, 3_200);
    renderPage();

    expect(screen.getByText("Loading dashboard")).toBeInTheDocument();
    expect(
      await screen.findByText(/Waking up the server/, {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(await screen.findByText("₹1.84L", {}, { timeout: 5_000 })).toBeInTheDocument();
  });
});
