import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import type { AuthProfile } from "@/features/auth/types";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  ARCHIVED,
  PIN,
  TOTE,
  makeProduct,
  movementListResponse,
  salesListResponse,
  staffProduct,
} from "@/test/inventory-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { ProductDetailPage } from "./product-detail-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PRODUCTS_URL = `${API_BASE}/products`;

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function detailUrl(id: string): string {
  return `${PRODUCTS_URL}/${id}`;
}

function mockDetail(product = TOTE, options: { staff?: boolean } = {}) {
  server.use(
    http.get(detailUrl(product.id), () =>
      HttpResponse.json({ data: options.staff ? staffProduct(product) : product }),
    ),
    http.get(`${detailUrl(product.id)}/movements`, () =>
      HttpResponse.json(movementListResponse([], { staff: options.staff })),
    ),
    http.get(`${detailUrl(product.id)}/sales`, () =>
      HttpResponse.json(salesListResponse([], { staff: options.staff })),
    ),
  );
}

function renderDetail(productId = TOTE.id) {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<ProductDetailPage productId={productId} />, { client: fake.client });
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  routerMock.back.mockReset();
  navigationMockState.pathname = `/inventory/${TOTE.id}`;
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("product detail — Owner", () => {
  it("shows the header, role-aware summary cards, description and placeholder tabs", async () => {
    mockProfile();
    mockDetail(
      makeProduct({
        name: "Chibi Tote Bag",
        description: "Heavy cotton tote\nwith a chibi print",
      }),
    );
    renderDetail();

    expect(await screen.findByRole("heading", { level: 1, name: "Chibi Tote Bag" })).toBeVisible();
    expect(screen.getByText(TOTE.sku)).toBeInTheDocument();
    expect(screen.getByText("Accessories")).toBeInTheDocument();
    expect(screen.getAllByText("In stock").length).toBeGreaterThan(0);

    for (const label of [
      "Stock",
      "Low-stock threshold",
      "Purchase price",
      "Selling price",
      "Gross margin",
      "Inventory value",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    expect(screen.getAllByText("₹180.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹399.00").length).toBeGreaterThan(0);
    expect(screen.getByText("54.9%")).toBeInTheDocument();
    expect(screen.getByText("₹7,560.00")).toBeInTheDocument();
    expect(screen.getByText(/Heavy cotton tote/)).toHaveClass("whitespace-pre-line");

    expect(screen.getByRole("button", { name: "Restock" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Adjust stock" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      `/inventory/${TOTE.id}/edit`,
    );
    expect(screen.getByRole("button", { name: "Archive" })).toBeEnabled();

    expect(await screen.findByText("No stock movements yet.")).toBeInTheDocument();
  });

  it("deep-links the tab and keeps it in the URL", async () => {
    navigationMockState.searchParams = new URLSearchParams("tab=sales");
    mockProfile();
    mockDetail();
    const user = userEvent.setup();
    renderDetail();

    expect(await screen.findByText("This product has not been sold yet.")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Stock history" }));
    expect(await screen.findByText("No stock movements yet.")).toBeInTheDocument();
    expect(routerMock.replace).toHaveBeenCalledWith(`?tab=stock`, { scroll: false });
  });

  it("shows an empty description state", async () => {
    mockProfile();
    mockDetail(makeProduct({ name: "Plain Product", description: null }));
    renderDetail("product-plain-product");

    expect(await screen.findByText("No description.")).toBeInTheDocument();
  });

  it("uses 1/2/3 summary columns and a horizontally scrollable tab bar", async () => {
    mockProfile();
    mockDetail();
    renderDetail();

    const summary = await screen.findByRole("region", { name: "Summary" });
    const grid = summary.querySelector(".grid");

    expect(grid).toHaveClass("grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
    expect(screen.getByRole("tablist", { name: "Product history" })).toHaveClass("overflow-x-auto");
  });
});

describe("product detail — states", () => {
  it("shows skeletons while loading", async () => {
    mockProfile();
    let resolve: (response: Response) => void = () => {};
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    server.use(http.get(detailUrl(TOTE.id), () => pending));
    renderDetail();

    expect(await screen.findByTestId("product-detail-loading")).toBeInTheDocument();
    resolve(HttpResponse.json({ data: TOTE }));
    expect(await screen.findByRole("heading", { name: "Chibi Tote Bag" })).toBeInTheDocument();
  });

  it("shows product not found with a back link", async () => {
    mockProfile();
    server.use(
      http.get(detailUrl(TOTE.id), () =>
        HttpResponse.json(
          {
            error: {
              code: "NOT_FOUND",
              message: "Product not found.",
              request_id: "req-missing",
            },
          },
          { status: 404 },
        ),
      ),
    );
    renderDetail();

    expect(await screen.findByRole("heading", { name: "Product not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to inventory" })).toHaveAttribute(
      "href",
      "/inventory",
    );
  });

  it("shows an inline error with the request ID and retries", async () => {
    let calls = 0;
    mockProfile();
    server.use(
      http.get(detailUrl(TOTE.id), () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The catalogue is unavailable.",
                request_id: "req-detail-500",
              },
            },
            { status: 500 },
          );
        }
        return HttpResponse.json({ data: TOTE });
      }),
    );
    const user = userEvent.setup();
    renderDetail();

    expect(await screen.findByText("Couldn't load this product")).toBeInTheDocument();
    expect(screen.getByText("The catalogue is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-detail-500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Chibi Tote Bag" })).toBeInTheDocument();
  });

  it("shows an out-of-stock banner and the archived banner with restore", async () => {
    mockProfile();
    mockDetail(PIN);
    const { unmount } = renderDetail(PIN.id);

    expect(await screen.findByText("Out of stock.")).toBeInTheDocument();
    unmount();

    mockDetail(ARCHIVED);
    renderDetail(ARCHIVED.id);
    expect(await screen.findByText("This product is archived.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
  });
});

describe("product detail — Staff", () => {
  it("omits cost, margin and inventory value and offers only Adjust", async () => {
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockDetail(TOTE, { staff: true });
    renderDetail();

    expect(await screen.findByRole("heading", { name: "Chibi Tote Bag" })).toBeInTheDocument();
    expect(screen.queryByText("Purchase price")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross margin")).not.toBeInTheDocument();
    expect(screen.queryByText("Inventory value")).not.toBeInTheDocument();
    expect(screen.queryByText("₹180.00")).not.toBeInTheDocument();
    expect(screen.getByText("₹399.00")).toBeInTheDocument();

    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Restock/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust stock" })).toBeEnabled();
  });

  it("keeps an archived product read-only for Staff", async () => {
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockDetail(ARCHIVED, { staff: true });
    renderDetail(ARCHIVED.id);

    expect(await screen.findByText("This product is archived.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Adjust stock/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Ask the owner to restore it/)).toBeInTheDocument();
  });
});

describe("product detail — archive and restore", () => {
  it("blocks archive with stock and never calls the API", async () => {
    let archiveCalls = 0;
    mockProfile();
    mockDetail(makeProduct({ name: "Chibi Tote Bag", stock_quantity: 5 }));
    server.use(
      http.post(`${detailUrl(TOTE.id)}/archive`, () => {
        archiveCalls += 1;
        return HttpResponse.json({ data: TOTE });
      }),
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Chibi Tote Bag?" });

    expect(
      within(dialog).getByText(/Stock is 5 units, so this product can't be archived/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Adjust stock" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Archive product" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(archiveCalls).toBe(0);

    await user.click(within(dialog).getByRole("button", { name: "Adjust stock" }));
    expect(await screen.findByRole("dialog", { name: "Adjust stock" })).toBeInTheDocument();
  });

  it("archives a zero-stock product and refreshes the banner", async () => {
    let zeroStock = makeProduct({
      name: "Enamel Pin Set",
      stock_quantity: 0,
      stock_status: "out",
    });
    let posted = 0;
    mockProfile();
    server.use(
      http.get(detailUrl(zeroStock.id), () => HttpResponse.json({ data: zeroStock })),
      http.post(`${detailUrl(zeroStock.id)}/archive`, () => {
        posted += 1;
        zeroStock = { ...zeroStock, is_active: false, stock_status: "archived" };
        return HttpResponse.json({ data: zeroStock });
      }),
    );
    const user = userEvent.setup();
    renderDetail(zeroStock.id);

    await user.click(await screen.findByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Enamel Pin Set?" });
    await user.click(within(dialog).getByRole("button", { name: "Archive product" }));

    expect(await screen.findByText("Product archived")).toBeInTheDocument();
    expect(posted).toBe(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("This product is archived.")).toBeInTheDocument();
  });

  it("restores an archived product", async () => {
    let archived = ARCHIVED;
    mockProfile();
    server.use(
      http.get(detailUrl(archived.id), () => HttpResponse.json({ data: archived })),
      http.post(`${detailUrl(archived.id)}/restore`, () => {
        archived = { ...archived, is_active: true, stock_status: "out" };
        return HttpResponse.json({ data: archived });
      }),
    );
    const user = userEvent.setup();
    renderDetail(archived.id);

    await user.click(await screen.findByRole("button", { name: "Restore" }));
    const dialog = await screen.findByRole("dialog", { name: "Restore Retired Tee?" });
    await user.click(within(dialog).getByRole("button", { name: "Restore product" }));

    expect(await screen.findByText("Product restored")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText("This product is archived.")).not.toBeInTheDocument(),
    );
  });

  it("opens the archive dialog from a list deep link", async () => {
    navigationMockState.searchParams = new URLSearchParams("action=archive");
    mockProfile();
    mockDetail(makeProduct({ name: "Chibi Tote Bag", stock_quantity: 0, stock_status: "out" }));
    renderDetail();

    expect(
      await screen.findByRole("dialog", { name: "Archive Chibi Tote Bag?" }),
    ).toBeInTheDocument();
  });

  it("explains a 409 PRODUCT_MODIFIED and offers reload", async () => {
    let calls = 0;
    mockProfile();
    server.use(
      http.get(detailUrl(TOTE.id), () => {
        calls += 1;
        return HttpResponse.json({
          data: makeProduct({ name: "Chibi Tote Bag", stock_quantity: 0, stock_status: "out" }),
        });
      }),
      http.post(`${detailUrl(TOTE.id)}/archive`, () =>
        HttpResponse.json(
          {
            error: {
              code: "PRODUCT_MODIFIED",
              message: "This product changed since you opened it.",
              request_id: "req-modified",
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog", { name: "Archive Chibi Tote Bag?" });
    await user.click(within(dialog).getByRole("button", { name: "Archive product" }));

    expect(
      await within(dialog).findByText("This product changed since you opened it."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Reload latest" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Reload latest" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls).toBeGreaterThan(1);
  });
});
