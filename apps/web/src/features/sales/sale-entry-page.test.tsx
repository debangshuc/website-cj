import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UserEvent } from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  ENTRY_HOODIE,
  ENTRY_OUT_OF_STOCK,
  ENTRY_PIN,
  ENTRY_TOTE,
  PAYMENT_CARD,
  PAYMENT_UPI,
  entryProductsResponse,
  makeCreatedSale,
} from "@/test/sales-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { addDays, formatBusinessDate, istToday } from "./dates";
import type { AuthProfile } from "@/features/auth/types";
import type { SaleCreateInput, SaleEntryProduct } from "./types";
import { SaleEntryPage } from "./sale-entry-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 6_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PAYMENTS_URL = `${API_BASE}/payment-methods`;
const META_URL = `${API_BASE}/meta`;
const PRODUCTS_URL = `${API_BASE}/products`;
const SALES_URL = `${API_BASE}/sales`;

const TODAY = istToday();

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function mockStaffProfile() {
  mockProfile(
    createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
  );
}

function mockOwnerPayments(methods = [PAYMENT_UPI, PAYMENT_CARD]) {
  server.use(http.get(PAYMENTS_URL, () => HttpResponse.json({ data: methods })));
}

function mockStaffMeta(methods = [PAYMENT_UPI, PAYMENT_CARD]) {
  server.use(http.get(META_URL, () => HttpResponse.json({ data: { payment_methods: methods } })));
}

function mockProducts(products: SaleEntryProduct[] = [ENTRY_TOTE, ENTRY_PIN, ENTRY_HOODIE]) {
  server.use(
    http.get(PRODUCTS_URL, ({ request }) => {
      const url = new URL(request.url);
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const pageSize = Number(url.searchParams.get("page_size") ?? "8");
      const matches = q
        ? products.filter(
            (product) =>
              product.name.toLowerCase().includes(q) ||
              (product.sku ?? "").toLowerCase().includes(q),
          )
        : products;

      return HttpResponse.json(entryProductsResponse(matches.slice(0, pageSize)));
    }),
  );
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SaleEntryPage />, { client: fake.client });
}

async function renderReady() {
  renderPage();
  await screen.findByRole("combobox", { name: "Payment method" });
  return screen.getByRole("combobox", { name: "Find products" });
}

function summaryButton(): HTMLElement {
  return screen.getByTestId("summary-record-sale");
}

async function searchFor(user: UserEvent, text: string) {
  const input = screen.getByRole("combobox", { name: "Find products" });
  await user.clear(input);
  await user.type(input, text);
}

async function addProduct(user: UserEvent, search: string, name: RegExp) {
  await searchFor(user, search);
  const option = await screen.findByRole("option", { name });
  await user.click(option);
}

function quantityInput(name: string): HTMLElement {
  return screen.getByLabelText(`Quantity for ${name}`);
}

function priceInput(name: string): HTMLElement {
  return screen.getByLabelText(`Unit price for ${name}`);
}

beforeEach(() => {
  routerMock.push.mockReset();
  routerMock.back.mockReset();
  routerMock.replace.mockReset();
  navigationMockState.pathname = "/sales/new";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("record sale — cart and totals", () => {
  it("adds, merges and removes lines, then shows accurate totals", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    expect(summaryButton()).toBeDisabled();
    expect(screen.getByText("No items in this sale yet")).toBeInTheDocument();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await addProduct(user, "tote", /Chibi Tote Bag/);
    await addProduct(user, "pin", /Chibi Enamel Pin/);

    expect(screen.getAllByTestId(/^sale-line-/)).toHaveLength(2);
    expect(quantityInput("Chibi Tote Bag")).toHaveValue("2");
    expect(quantityInput("Chibi Enamel Pin")).toHaveValue("1");

    fireEvent.change(quantityInput("Chibi Tote Bag"), { target: { value: "2" } });
    expect(screen.getAllByText("₹927.00").length).toBeGreaterThan(0);
    expect(screen.getByText("Total cost")).toBeInTheDocument();
    expect(screen.getByText("₹400.00")).toBeInTheDocument();
    expect(screen.getByText("₹527.00")).toBeInTheDocument();
    expect(screen.getByText("56.9%")).toBeInTheDocument();
    expect(summaryButton()).toBeEnabled();

    const toteRow = screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`);
    await user.click(
      within(toteRow).getByRole("button", { name: "Remove Chibi Tote Bag from sale" }),
    );

    expect(screen.getAllByTestId(/^sale-line-/)).toHaveLength(1);
    expect(screen.getAllByText("₹129.00").length).toBeGreaterThan(0);
  });

  it("clamps quantity input to available stock and explains the limit", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "pin", /Chibi Enamel Pin/);
    fireEvent.change(quantityInput("Chibi Enamel Pin"), { target: { value: "9" } });

    expect(quantityInput("Chibi Enamel Pin")).toHaveValue("3");
    expect(screen.getAllByText("Only 3 available.").length).toBeGreaterThan(0);
  });

  it("marks a price override and keeps totals live", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    fireEvent.change(priceInput("Chibi Tote Bag"), { target: { value: "299" } });
    fireEvent.blur(priceInput("Chibi Tote Bag"));

    expect(screen.getByText("Overridden")).toBeInTheDocument();
    expect(screen.getByText("Listed ₹399.00")).toBeInTheDocument();
    expect(priceInput("Chibi Tote Bag")).toHaveValue("299.00");
    expect(screen.getAllByText("₹299.00").length).toBeGreaterThan(0);
  });

  it("hides cost, profit and margin from Staff", async () => {
    mockStaffProfile();
    mockStaffMeta();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);

    expect(screen.queryByText("Total cost")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross profit")).not.toBeInTheDocument();
    expect(screen.queryByText("Gross margin")).not.toBeInTheDocument();
    expect(screen.queryByText(/Profit/)).not.toBeInTheDocument();
    expect(screen.getAllByText("₹399.00").length).toBeGreaterThan(0);
  });

  it("lists out-of-stock products but refuses to add them", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts([ENTRY_OUT_OF_STOCK]);
    const user = userEvent.setup();
    await renderReady();

    await searchFor(user, "sticker");
    const option = await screen.findByRole("option", { name: /Sold Out Sticker/ });
    expect(option).toHaveAttribute("aria-disabled", "true");
    await user.click(option);

    expect(screen.getByText("No items in this sale yet")).toBeInTheDocument();
  });
});

describe("record sale — submission", () => {
  it("records a small sale without confirmation and shows the success state", async () => {
    const bodies: SaleCreateInput[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);
        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(summaryButton());

    expect(await screen.findByText("Sale recorded")).toBeInTheDocument();
    expect(screen.getByText(/RC-000175/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      payment_method_id: PAYMENT_UPI.id,
      customer_name: null,
      customer_phone: null,
      note: null,
      items: [{ product_id: ENTRY_TOTE.id, quantity: 1, unit_price_paise: 39_900 }],
    });
    expect(bodies[0].sold_at).toMatch(/\+05:30$/);
    expect(bodies[0].client_reference).toMatch(/^[0-9a-f-]{36}$/i);
    expect(window.localStorage.getItem("retro-chibi:last-payment-method")).toBe(PAYMENT_UPI.id);
  });

  it("confirms a price override, then posts the overridden price", async () => {
    const bodies: SaleCreateInput[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);
        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    fireEvent.change(priceInput("Chibi Tote Bag"), { target: { value: "299" } });
    await user.click(summaryButton());

    const dialog = await screen.findByRole("dialog", { name: "Record this sale?" });
    expect(within(dialog).getByText("Includes 1 price override.")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Go back" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await user.click(summaryButton());
    const reopened = await screen.findByRole("dialog", { name: "Record this sale?" });
    await user.click(within(reopened).getByRole("button", { name: "Record sale" }));

    await screen.findByText("Sale recorded");
    expect(bodies[0].items[0]).toEqual({
      product_id: ENTRY_TOTE.id,
      quantity: 1,
      unit_price_paise: 29_900,
    });
  });

  it("confirms a total of ₹10,000 or more", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, () =>
        HttpResponse.json({ data: makeCreatedSale({ total_paise: 1_039_200 }) }, { status: 201 }),
      ),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "hoodie", /Sakura Hoodie/);
    fireEvent.change(quantityInput("Sakura Hoodie"), { target: { value: "8" } });

    expect(screen.getAllByText("₹10,392.00").length).toBeGreaterThan(0);
    await user.click(summaryButton());

    const dialog = await screen.findByRole("dialog", { name: "Record this sale?" });
    expect(within(dialog).getByText(/1 item · 8 units · ₹10,392.00/)).toBeInTheDocument();
  });

  it("allows backdating, confirms it, and blocks future dates", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();
    await addProduct(user, "tote", /Chibi Tote Bag/);

    const yesterday = addDays(TODAY, -1);
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: yesterday } });
    await user.click(summaryButton());

    const dialog = await screen.findByRole("dialog", { name: "Record this sale?" });
    expect(within(dialog).getByText(new RegExp(formatBusinessDate(yesterday)))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Go back" }));

    fireEvent.change(screen.getByLabelText("Date"), { target: { value: addDays(TODAY, 1) } });
    expect(screen.getByText("Sales cannot be dated in the future.")).toBeInTheDocument();
    expect(screen.getByLabelText("Date")).toHaveAttribute("max", TODAY);
    expect(summaryButton()).toBeDisabled();
  });

  it("shows the cold-start banner and retries with the same client reference", async () => {
    const bodies: SaleCreateInput[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);

        if (bodies.length === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "SERVICE_UNAVAILABLE",
                message: "The service is waking up.",
                request_id: "req-cold-start",
              },
            },
            { status: 503 },
          );
        }

        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(summaryButton());

    expect(await screen.findByText(/Waking up the server/)).toBeInTheDocument();
    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Sale recorded");

    expect(bodies).toHaveLength(2);
    expect(bodies[1].client_reference).toBe(bodies[0].client_reference);
  });

  it("keeps the cart and highlights lines when stock ran out", async () => {
    const bodies: SaleCreateInput[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);

        if (bodies.length === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INSUFFICIENT_STOCK",
                message: "Not enough stock for 1 item(s).",
                request_id: "req-stock",
                details: {
                  items: [
                    {
                      product_id: ENTRY_TOTE.id,
                      product_name: ENTRY_TOTE.name,
                      requested: 3,
                      available: 2,
                    },
                  ],
                },
              },
            },
            { status: 409 },
          );
        }

        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    fireEvent.change(quantityInput("Chibi Tote Bag"), { target: { value: "3" } });
    await user.click(summaryButton());

    expect(await screen.findByText("Some items need attention")).toBeInTheDocument();
    expect(screen.getByText(/Some items sold out before this sale/)).toBeInTheDocument();
    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();
    expect(screen.getAllByText("Only 2 available.").length).toBeGreaterThan(0);
    expect(quantityInput("Chibi Tote Bag")).toHaveValue("3");

    fireEvent.change(quantityInput("Chibi Tote Bag"), { target: { value: "2" } });
    expect(screen.queryByText("Some items need attention")).not.toBeInTheDocument();

    await user.click(summaryButton());
    await screen.findByText("Sale recorded");
    expect(bodies[1].items[0].quantity).toBe(2);
  });

  it("lets Staff record a sale", async () => {
    const bodies: SaleCreateInput[] = [];
    mockStaffProfile();
    mockStaffMeta();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);
        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    expect(screen.queryByText("Total cost")).not.toBeInTheDocument();
    await user.click(summaryButton());

    expect(await screen.findByText("Sale recorded")).toBeInTheDocument();
    expect(bodies).toHaveLength(1);
    expect(bodies[0].payment_method_id).toBe(PAYMENT_UPI.id);
  });

  it("blocks submission when there is no active payment method", async () => {
    mockProfile();
    mockOwnerPayments([]);
    mockProducts();
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("No payment method is available")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a payment method" })).toHaveAttribute(
      "href",
      "/settings?tab=payments",
    );
    expect(summaryButton()).toBeDisabled();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    expect(summaryButton()).toBeDisabled();
  });

  it("refreshes payment methods when the chosen one became inactive", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: "INVALID_PAYMENT_METHOD",
              message: "Choose an active payment method.",
              request_id: "req-payment",
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(summaryButton());

    expect(
      await screen.findByText("That payment method is no longer available. Choose another one."),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Payment method" })).toBeInTheDocument();
  });

  it("keeps the cart on a 500 and retries safely", async () => {
    const bodies: SaleCreateInput[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);

        if (bodies.length === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The ledger is unavailable.",
                request_id: "req-500",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(summaryButton());

    expect(await screen.findByText("The ledger is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("Reference: req-500")).toBeInTheDocument();
    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Sale recorded");
    expect(bodies[1].client_reference).toBe(bodies[0].client_reference);
  });

  it("shows the server future-date error inline", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: "FUTURE_SALE_DATE",
              message: "Sales cannot be dated in the future.",
              request_id: "req-future",
            },
          },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(summaryButton());

    expect(await screen.findByText("Sales cannot be dated in the future.")).toBeInTheDocument();
    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();
  });

  it("starts a new cart and reference after recording another sale", async () => {
    const bodies: SaleCreateInput[] = [];
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    server.use(
      http.post(SALES_URL, async ({ request }) => {
        bodies.push((await request.json()) as SaleCreateInput);
        return HttpResponse.json({ data: makeCreatedSale() }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(summaryButton());
    await screen.findByText("Sale recorded");

    expect(screen.getByRole("link", { name: "View sale" })).toHaveAttribute(
      "href",
      `/sales/${makeCreatedSale().id}`,
    );

    await user.click(screen.getByRole("button", { name: "Record another sale" }));
    expect(screen.getByText("No items in this sale yet")).toBeInTheDocument();

    await addProduct(user, "pin", /Chibi Enamel Pin/);
    await user.click(summaryButton());
    await screen.findByText("Sale recorded");

    expect(bodies).toHaveLength(2);
    expect(bodies[1].client_reference).not.toBe(bodies[0].client_reference);
  });
});

describe("record sale — flow, keyboard and guard", () => {
  it("moves through the mobile two-step flow without losing the cart", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    const cartColumn = screen.getByTestId("entry-cart-column");
    const summaryColumn = screen.getByTestId("entry-summary-column");
    expect(cartColumn).not.toHaveClass("hidden");
    expect(summaryColumn).toHaveClass("hidden");

    await user.click(screen.getByRole("button", { name: /Review sale/ }));
    expect(cartColumn).toHaveClass("hidden");
    expect(summaryColumn).not.toHaveClass("hidden");

    await user.click(screen.getByRole("button", { name: "Add more products" }));
    expect(cartColumn).not.toHaveClass("hidden");
    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();
  });

  it("supports / focus, arrow keys and Enter to add a product", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await user.keyboard("/");
    const search = screen.getByRole("combobox", { name: "Find products" });
    expect(search).toHaveFocus();

    await user.type(search, "tote");
    await screen.findByRole("option", { name: /Chibi Tote Bag/ });
    await user.keyboard("{ArrowDown}{Enter}");

    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();
    await waitFor(() => expect(search).toHaveFocus());
  });

  it("adds a new search focus from Enter in the quantity field", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    const quantity = quantityInput("Chibi Tote Bag");
    quantity.focus();
    await user.keyboard("{Enter}");

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Find products" })).toHaveFocus(),
    );
  });

  it("guards an unsaved cart on Cancel and discards only after confirmation", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    const dialog = await screen.findByRole("dialog", { name: "Discard this sale?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId(`sale-line-${ENTRY_TOTE.id}`)).toBeInTheDocument();
    expect(routerMock.push).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const reopened = await screen.findByRole("dialog", { name: "Discard this sale?" });
    await user.click(within(reopened).getByRole("button", { name: "Discard sale" }));

    expect(routerMock.push).toHaveBeenCalledWith("/sales");
  });

  it("guards browser back and page unload while the cart has items", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await addProduct(user, "tote", /Chibi Tote Bag/);

    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    window.dispatchEvent(new PopStateEvent("popstate"));
    const dialog = await screen.findByRole("dialog", { name: "Discard this sale?" });
    await user.click(within(dialog).getByRole("button", { name: "Discard sale" }));

    expect(routerMock.back).toHaveBeenCalled();
  });

  it("shows an empty catalogue message with a role-aware action", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts([]);
    renderPage();

    expect(await screen.findByText("No products yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Inventory" })).toHaveAttribute("href", "/inventory");
  });

  it("shows no-match copy and clears the search", async () => {
    mockProfile();
    mockOwnerPayments();
    mockProducts();
    const user = userEvent.setup();
    await renderReady();

    await searchFor(user, "zzz");
    expect(await screen.findByText("No products match “zzz”")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Clear search" }).at(-1)!);
    expect(screen.queryByText(/No products match/)).not.toBeInTheDocument();
  });

  it("shows a product-search error with retry", async () => {
    let calls = 0;
    mockProfile();
    mockOwnerPayments();
    server.use(
      http.get(PRODUCTS_URL, ({ request }) => {
        const url = new URL(request.url);

        // The mount-time catalogue probe succeeds; only the search fails once.
        if (!url.searchParams.get("q")) {
          return HttpResponse.json(entryProductsResponse([ENTRY_TOTE]));
        }

        calls += 1;

        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "Products unavailable.",
                request_id: "req-products",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json(entryProductsResponse([ENTRY_TOTE]));
      }),
    );
    const user = userEvent.setup();
    await renderReady();

    await searchFor(user, "tote");
    expect(await screen.findByText("Couldn't load products.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("option", { name: /Chibi Tote Bag/ })).toBeInTheDocument();
  });
});
