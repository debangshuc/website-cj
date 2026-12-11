import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  ARCHIVED,
  HOODIE,
  NOTEBOOK,
  PIN,
  TOTE,
  makeProduct,
  productListResponse,
} from "@/test/inventory-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { AuthProfile } from "@/features/auth/types";
import { InventoryListPage } from "./inventory-list-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PRODUCTS_URL = `${API_BASE}/products`;
const CATEGORIES_URL = `${API_BASE}/categories`;
const META_URL = `${API_BASE}/meta`;

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function mockOwnerCategories() {
  server.use(
    http.get(CATEGORIES_URL, () =>
      HttpResponse.json({
        data: [
          { id: "cat-accessories", name: "Accessories", is_active: true },
          { id: "cat-apparel", name: "Apparel", is_active: true },
          { id: "cat-vintage", name: "Vintage", is_active: false },
        ],
      }),
    ),
  );
}

function mockStaffMeta() {
  server.use(
    http.get(META_URL, () =>
      HttpResponse.json({
        data: {
          categories: [
            { id: "cat-accessories", name: "Accessories" },
            { id: "cat-apparel", name: "Apparel" },
          ],
        },
      }),
    ),
  );
}

function mockProducts(response = productListResponse([TOTE, HOODIE, PIN, NOTEBOOK])) {
  server.use(http.get(PRODUCTS_URL, () => HttpResponse.json(response)));
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<InventoryListPage />, { client: fake.client });
}

async function findTable() {
  return screen.findByRole("table", { name: "Products" });
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  navigationMockState.pathname = "/inventory";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("inventory list — Owner", () => {
  it("shows role-aware columns, formatted money, stock badges and the summary strip", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts();
    renderPage();

    const table = await findTable();
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Product", "Category", "Cost", "Selling", "Stock", "Status", "Updated", "Actions"]);

    const toteRow = within(table).getByRole("row", { name: /Chibi Tote Bag/ });
    expect(within(toteRow).getByText("₹180.00")).toBeInTheDocument();
    expect(within(toteRow).getByText("₹399.00")).toBeInTheDocument();
    expect(within(toteRow).getByText("42")).toBeInTheDocument();
    expect(within(toteRow).getAllByText("In stock")).toHaveLength(2);
    expect(within(toteRow).getByRole("link", { name: "Chibi Tote Bag" })).toHaveAttribute(
      "href",
      "/inventory/product-chibi-tote-bag",
    );

    const hoodieRow = within(table).getByRole("row", { name: /Sakura Hoodie/ });
    expect(within(hoodieRow).getByText("3 / 5")).toBeInTheDocument();
    expect(within(hoodieRow).getAllByText("Low stock").length).toBeGreaterThan(0);

    const pinRow = within(table).getByRole("row", { name: /Enamel Pin Set/ });
    expect(within(pinRow).getByText("0")).toBeInTheDocument();
    expect(within(pinRow).getAllByText("Out of stock").length).toBeGreaterThan(0);

    expect(screen.getByText("₹52,340.00")).toBeInTheDocument();
    expect(screen.getByText("126")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View 7 low stock products" })).toHaveAttribute(
      "href",
      "/inventory?stock=low",
    );
    expect(screen.getByRole("link", { name: "View 2 out of stock products" })).toHaveAttribute(
      "href",
      "/inventory?stock=out",
    );
    expect(screen.getByRole("link", { name: "Add product" })).toHaveAttribute(
      "href",
      "/inventory/new",
    );
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  });

  it("marks the sortable headers and toggles sort through the header", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts();
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    const stockHeader = within(table).getByRole("columnheader", { name: "Stock" });
    expect(stockHeader).toHaveAttribute("aria-sort", "none");

    await user.click(within(table).getByRole("button", { name: "Stock" }));

    expect(routerMock.replace).toHaveBeenLastCalledWith("/inventory?sort=stock_asc", {
      scroll: false,
    });
    expect(screen.getByText("Sorted by Stock: low to high")).toBeInTheDocument();
  });

  it("opens the archived view from the URL and from the show-archived toggle", async () => {
    navigationMockState.searchParams = new URLSearchParams("stock=archived");
    mockProfile();
    mockOwnerCategories();
    mockProducts(productListResponse([ARCHIVED], { meta: { total: 1 } }));
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    expect(within(table).getByText("Retired Tee")).toBeInTheDocument();
    expect(within(table).getAllByText("Archived").length).toBeGreaterThan(0);
    expect(screen.getByText("Showing 1 archived product")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show archived" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      "/inventory?stock=archived&include_archived=1",
      { scroll: false },
    );
  });

  it("opens the row action menu with live view/edit/archive actions", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts();
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    await user.click(within(table).getByRole("button", { name: "Actions for Chibi Tote Bag" }));
    const menu = await screen.findByRole("menu");

    expect(within(menu).getByRole("menuitem", { name: "View details" })).toBeEnabled();
    expect(within(menu).getByRole("menuitem", { name: "Edit product" })).toBeEnabled();
    expect(within(menu).getByRole("menuitem", { name: "Restock" })).toBeEnabled();
    expect(within(menu).getByRole("menuitem", { name: "Adjust stock" })).toBeEnabled();
    expect(within(menu).getByRole("menuitem", { name: "Archive" })).toBeEnabled();

    await user.click(within(menu).getByRole("menuitem", { name: "Edit product" }));
    expect(routerMock.push).toHaveBeenCalledWith("/inventory/product-chibi-tote-bag/edit");

    await user.click(within(table).getByRole("button", { name: "Actions for Chibi Tote Bag" }));
    const restockMenu = await screen.findByRole("menu");
    await user.click(within(restockMenu).getByRole("menuitem", { name: "Restock" }));
    expect(routerMock.push).toHaveBeenCalledWith(
      "/inventory/product-chibi-tote-bag?action=restock",
    );
  });

  it("opens the archive dialog deep link and restores an archived row from the menu", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts(productListResponse([TOTE, ARCHIVED]));
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    await user.click(within(table).getByRole("button", { name: "Actions for Chibi Tote Bag" }));
    let menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "Archive" }));
    expect(routerMock.push).toHaveBeenCalledWith(
      "/inventory/product-chibi-tote-bag?action=archive",
    );

    await user.click(within(table).getByRole("button", { name: "Actions for Retired Tee" }));
    menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: "Edit product" })).not.toBeInTheDocument();
    await user.click(within(menu).getByRole("menuitem", { name: "Restore" }));
    expect(routerMock.push).toHaveBeenCalledWith("/inventory/product-retired-tee?action=restore");
  });
});

describe("inventory list — Staff", () => {
  it("hides cost, inventory value, export and add-product actions", async () => {
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockStaffMeta();
    mockProducts(productListResponse([TOTE, HOODIE], { staff: true }));
    renderPage();

    const table = await findTable();
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Product", "Category", "Selling", "Stock", "Status", "Updated", "Actions"]);

    expect(screen.queryByText("Cost")).not.toBeInTheDocument();
    expect(screen.queryByText("Inventory value")).not.toBeInTheDocument();
    expect(screen.queryByText("₹180.00")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add product" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show archived" })).not.toBeInTheDocument();

    expect(within(table).getByText("₹399.00")).toBeInTheDocument();
  });

  it("does not offer the archived stock filter and only exposes Staff row actions", async () => {
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockStaffMeta();
    mockProducts(productListResponse([TOTE], { staff: true }));
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    await user.click(screen.getByRole("combobox", { name: "Stock" }));
    expect(await screen.findByRole("option", { name: "Low stock" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Archived" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(within(table).getByRole("button", { name: "Actions for Chibi Tote Bag" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "View details" })).toBeEnabled();
    expect(within(menu).getByRole("menuitem", { name: "Adjust stock" })).toBeEnabled();
    expect(within(menu).queryByRole("menuitem", { name: /Edit product/ })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /Restock/ })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /Archive/ })).not.toBeInTheDocument();

    await user.click(within(menu).getByRole("menuitem", { name: "Adjust stock" }));
    expect(routerMock.push).toHaveBeenCalledWith("/inventory/product-chibi-tote-bag?action=adjust");
  });

  it("drops an archived deep link, explains why and requests the normal list", async () => {
    navigationMockState.searchParams = new URLSearchParams("stock=archived&include_archived=1");
    const requested: URL[] = [];
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockStaffMeta();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(productListResponse([TOTE], { staff: true }));
      }),
    );
    renderPage();

    await findTable();
    expect(
      await screen.findByText("The archived view is only available to the Owner."),
    ).toBeInTheDocument();
    expect(routerMock.replace).toHaveBeenCalledWith("/inventory", { scroll: false });

    for (const url of requested) {
      expect(url.searchParams.get("stock")).toBeNull();
      expect(url.searchParams.get("include_archived")).toBeNull();
    }
  });
});

describe("inventory list — search and URL filters", () => {
  it("debounces search into one server request and resets to page 1", async () => {
    const requested: URL[] = [];
    mockProfile();
    mockOwnerCategories();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(productListResponse([TOTE]));
      }),
    );
    const user = userEvent.setup();
    renderPage();

    await findTable();
    requested.length = 0;

    await user.type(screen.getByRole("searchbox", { name: "Search products" }), "tote");

    await waitFor(() => {
      expect(requested.some((url) => url.searchParams.get("q") === "tote")).toBe(true);
    });

    expect(requested.filter((url) => url.searchParams.has("q"))).toHaveLength(1);
    const searchRequest = requested.find((url) => url.searchParams.get("q") === "tote");
    expect(searchRequest?.searchParams.get("page")).toBe("1");
    expect(routerMock.replace).toHaveBeenLastCalledWith("/inventory?q=tote", { scroll: false });
  });

  it("keeps filters, sort, pagination and page size in the URL", async () => {
    const requested: URL[] = [];
    mockProfile();
    mockOwnerCategories();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(
          productListResponse([TOTE, HOODIE, PIN, NOTEBOOK], {
            meta: { total: 126, total_pages: 6 },
          }),
        );
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.click(screen.getByRole("combobox", { name: "Category" }));
    await user.click(await screen.findByRole("option", { name: "Apparel" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/inventory?category=cat-apparel", {
      scroll: false,
    });

    await user.click(screen.getByRole("combobox", { name: "Stock" }));
    await user.click(await screen.findByRole("option", { name: "Low stock" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      "/inventory?category=cat-apparel&stock=low",
      { scroll: false },
    );

    await user.click(screen.getByRole("combobox", { name: "Sort" }));
    await user.click(await screen.findByRole("option", { name: "Stock: low to high" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      "/inventory?category=cat-apparel&stock=low&sort=stock_asc",
      { scroll: false },
    );

    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith(
      "/inventory?category=cat-apparel&stock=low&sort=stock_asc&page=2",
      { scroll: false },
    );

    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "50 per page" }));
    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenLastCalledWith(
        "/inventory?category=cat-apparel&stock=low&sort=stock_asc&size=50",
        { scroll: false },
      ),
    );

    await waitFor(() => {
      const last = requested.at(-1);
      expect(last?.searchParams.get("category")).toBe("cat-apparel");
      expect(last?.searchParams.get("stock")).toBe("low");
      expect(last?.searchParams.get("sort")).toBe("stock_asc");
      expect(last?.searchParams.get("page_size")).toBe("50");
      expect(last?.searchParams.get("page")).toBe("1");
    });
  });

  it("reads filters from a deep link and shows the filtered summary line", async () => {
    navigationMockState.searchParams = new URLSearchParams(
      "stock=low&sort=stock_asc&page=2&size=10",
    );
    const requested: URL[] = [];
    mockProfile();
    mockOwnerCategories();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(productListResponse([HOODIE]));
      }),
    );
    renderPage();

    await findTable();
    const first = requested[0];
    expect(first.searchParams.get("stock")).toBe("low");
    expect(first.searchParams.get("sort")).toBe("stock_asc");
    expect(first.searchParams.get("page")).toBe("2");
    expect(first.searchParams.get("page_size")).toBe("10");

    expect(screen.getByRole("combobox", { name: "Stock" })).toHaveTextContent("Low stock");
    expect(screen.getByRole("combobox", { name: "Sort" })).toHaveTextContent("Stock: low to high");
    expect(screen.getByText("Showing 1 of 126 products")).toBeInTheDocument();
  });

  it("falls back from invalid URL values with an inline notice", async () => {
    navigationMockState.searchParams = new URLSearchParams("stock=torn&sort=cheap&page=0&size=7");
    const requested: URL[] = [];
    mockProfile();
    mockOwnerCategories();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json(productListResponse([TOTE]));
      }),
    );
    renderPage();

    await findTable();
    expect(
      screen.getByText("That stock filter isn't available. Showing all stock."),
    ).toBeInTheDocument();
    expect(requested[0].searchParams.get("stock")).toBeNull();
    expect(requested[0].searchParams.get("sort")).toBeNull();
    expect(requested[0].searchParams.get("page_size")).toBe("25");
  });

  it("navigates to the product detail from a row and a mobile card", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts();
    const user = userEvent.setup();
    renderPage();

    const table = await findTable();
    await user.click(within(table).getByText("SKU-CHIBI-"));
    expect(routerMock.push).toHaveBeenLastCalledWith("/inventory/product-chibi-tote-bag");

    const cards = screen.getByTestId("inventory-card-view");
    await user.click(within(cards).getByText(/SKU-CHIBI-/));
    expect(routerMock.push).toHaveBeenLastCalledWith("/inventory/product-chibi-tote-bag");
  });
});

describe("inventory list — states", () => {
  it("renders mobile cards from 768px down and keeps the table at larger widths", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts();
    renderPage();
    await findTable();

    expect(screen.getByTestId("inventory-table-view")).toHaveClass("hidden", "md:block");
    const cards = screen.getByTestId("inventory-card-view");
    expect(cards).toHaveClass("md:hidden");

    expect(within(cards).getByText("Chibi Tote Bag")).toBeInTheDocument();
    expect(within(cards).getByText(/SKU-CHIBI-.*Accessories/)).toBeInTheDocument();
    expect(within(cards).getByText("Cost ₹180.00")).toBeInTheDocument();
    expect(within(cards).getByRole("button", { name: "Actions for Chibi Tote Bag" })).toHaveClass(
      "size-11",
    );
  });

  it("shows the empty state with the role-appropriate next step", async () => {
    mockProfile();
    mockOwnerCategories();
    mockProducts(
      productListResponse([], {
        summary: {
          total_products: 0,
          in_stock: 0,
          low_stock: 0,
          out_of_stock: 0,
          inventory_value_paise: 0,
        },
        meta: { total: 0, total_pages: 0 },
      }),
    );
    renderPage();

    expect(await screen.findByText("No products yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add your first product" })).toHaveAttribute(
      "href",
      "/inventory/new",
    );
  });

  it("shows the Staff empty state without an add action", async () => {
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockStaffMeta();
    mockProducts(
      productListResponse([], {
        staff: true,
        summary: { total_products: 0, in_stock: 0, low_stock: 0, out_of_stock: 0 },
        meta: { total: 0, total_pages: 0 },
      }),
    );
    renderPage();

    expect(await screen.findByText("No products yet")).toBeInTheDocument();
    expect(screen.getByText("Ask the owner to add products to the inventory.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add your first product" })).not.toBeInTheDocument();
  });

  it("shows no-results copy for search, stock, archived and out-of-range pages", async () => {
    navigationMockState.searchParams = new URLSearchParams("q=tote");
    mockProfile();
    mockOwnerCategories();
    mockProducts(productListResponse([], { meta: { total: 0, total_pages: 0 } }));
    const user = userEvent.setup();
    const view = renderPage();

    expect(await screen.findByText("No products match “tote”")).toBeInTheDocument();
    const clearButtons = screen.getAllByRole("button", { name: "Clear search" });
    await user.click(clearButtons[clearButtons.length - 1]);
    expect(routerMock.replace).toHaveBeenLastCalledWith("/inventory", { scroll: false });
    view.unmount();

    navigationMockState.searchParams = new URLSearchParams("stock=low");
    mockProducts(productListResponse([], { meta: { total: 0, total_pages: 0 } }));
    const low = renderPage();
    expect(await screen.findByText("No low-stock products")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all products" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/inventory", { scroll: false });
    low.unmount();

    navigationMockState.searchParams = new URLSearchParams("stock=archived");
    mockProducts(productListResponse([], { meta: { total: 0, total_pages: 0 } }));
    const archived = renderPage();
    expect(await screen.findByText("No archived products")).toBeInTheDocument();
    archived.unmount();

    navigationMockState.searchParams = new URLSearchParams("page=3");
    mockProducts(productListResponse([], { meta: { page: 3, total: 126, total_pages: 6 } }));
    renderPage();
    expect(await screen.findByText("No products on this page")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to first page" }));
    expect(routerMock.replace).toHaveBeenLastCalledWith("/inventory", { scroll: false });
  });

  it("shows a loading skeleton, then the rows", async () => {
    let resolveRequest: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveRequest = resolve;
    });

    mockProfile();
    mockOwnerCategories();
    server.use(http.get(PRODUCTS_URL, () => pending));
    renderPage();

    expect(await screen.findByTestId("inventory-loading")).toBeInTheDocument();
    expect(screen.getByText("Loading products")).toBeInTheDocument();

    resolveRequest(HttpResponse.json(productListResponse([TOTE])));
    expect(await findTable()).toBeInTheDocument();
    expect(screen.getAllByText("Chibi Tote Bag").length).toBeGreaterThan(0);
  });

  it("keeps the previous rows visible while a filtered refetch is in flight", async () => {
    let resolveSecond: (response: Response) => void = () => {};
    let calls = 0;
    const second = new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });

    mockProfile();
    mockOwnerCategories();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        calls += 1;
        const url = new URL(request.url);

        if (url.searchParams.get("q")) {
          return second;
        }

        return HttpResponse.json(productListResponse([TOTE]));
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.type(screen.getByRole("searchbox", { name: "Search products" }), "tote");
    await waitFor(() => expect(screen.getByTestId("inventory-refetch-bar")).toBeInTheDocument());
    expect(
      within(screen.getByTestId("inventory-table-view")).getByText("Chibi Tote Bag"),
    ).toBeInTheDocument();

    resolveSecond(HttpResponse.json(productListResponse([HOODIE])));
    await waitFor(() =>
      expect(
        within(screen.getByTestId("inventory-table-view")).getByText("Sakura Hoodie"),
      ).toBeInTheDocument(),
    );
    expect(calls).toBeGreaterThan(1);
  });

  it("shows an error card with the request ID and retries", async () => {
    let calls = 0;
    mockProfile();
    mockOwnerCategories();
    server.use(
      http.get(PRODUCTS_URL, () => {
        calls += 1;

        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The catalogue is unavailable.",
                request_id: "req-inventory-500",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json(productListResponse([TOTE]));
      }),
    );
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Couldn't load the inventory")).toBeInTheDocument();
    expect(screen.getByText("The catalogue is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-inventory-500")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search products" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await findTable()).toBeInTheDocument();
  });

  it("renders archived rows with the archived badge in the owner view", async () => {
    navigationMockState.searchParams = new URLSearchParams("include_archived=1");
    mockProfile();
    mockOwnerCategories();
    mockProducts(productListResponse([ARCHIVED, TOTE]));
    renderPage();

    const table = await findTable();
    expect(within(table).getAllByText("Archived").length).toBeGreaterThan(0);
    expect(within(table).getByRole("row", { name: /Retired Tee/ })).toBeInTheDocument();
  });

  it("shows the inactive category option only in the Owner archived view", async () => {
    navigationMockState.searchParams = new URLSearchParams("stock=archived");
    mockProfile();
    mockOwnerCategories();
    mockProducts(productListResponse([ARCHIVED]));
    const user = userEvent.setup();
    renderPage();
    await findTable();

    await user.click(screen.getByRole("combobox", { name: "Category" }));
    expect(await screen.findByRole("option", { name: "Vintage (inactive)" })).toBeInTheDocument();
  });

  it("keeps a long product name truncated with a tooltip and full accessible name", async () => {
    const longName =
      "Extra Long Product Name That Would Otherwise Push The Inventory Table Sideways";
    mockProfile();
    mockOwnerCategories();
    mockProducts(productListResponse([makeProduct({ name: longName })]));
    renderPage();

    const table = await findTable();
    const link = within(table).getByRole("link", { name: longName });
    expect(link).toHaveAttribute("title", longName);
    expect(link).toHaveClass("line-clamp-1");
  });
});
