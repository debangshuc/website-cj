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
  movementListResponse,
  salesListResponse,
  staffProduct,
} from "@/test/inventory-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { inventoryQueryKeys } from "./hooks";
import { ProductDetailPage } from "./product-detail-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PRODUCTS_URL = `${API_BASE}/products`;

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

function mockHistory(product = TOTE, staff = false) {
  server.use(
    http.get(`${detailUrl(product.id)}/movements`, () =>
      HttpResponse.json(movementListResponse([], { staff })),
    ),
    http.get(`${detailUrl(product.id)}/sales`, () =>
      HttpResponse.json(salesListResponse([], { staff })),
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

describe("restock dialog — Owner", () => {
  it("previews new stock and cost, submits, refreshes data and invalidates lists", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 });
    let stock = product.stock_quantity;
    let detailCalls = 0;
    let movementCalls = 0;
    let posted: unknown = null;

    mockProfile();
    server.use(
      http.get(detailUrl(product.id), () => {
        detailCalls += 1;
        return HttpResponse.json({ data: { ...product, stock_quantity: stock } });
      }),
      http.get(`${detailUrl(product.id)}/movements`, () => {
        movementCalls += 1;
        return HttpResponse.json(movementListResponse([]));
      }),
      http.get(`${detailUrl(product.id)}/sales`, () => HttpResponse.json(salesListResponse([]))),
      http.post(`${detailUrl(product.id)}/stock-in`, async ({ request }) => {
        posted = await request.json();
        stock = 66;
        return HttpResponse.json({
          product: { ...product, stock_quantity: 66, purchase_price_paise: 18500 },
          movement: makeMovement({
            movement_type: "stock_in",
            quantity_delta: 24,
            balance_after: 66,
            unit_cost_paise: 18500,
            note: "Invoice 2026-114",
          }),
        });
      }),
    );

    const user = userEvent.setup();
    const { queryClient } = renderDetail();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    await user.click(await screen.findByRole("button", { name: "Restock" }));
    const dialog = await screen.findByRole("dialog", { name: "Restock Chibi Tote Bag" });

    expect(within(dialog).getByText(/Current stock: 42/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Quantity received/)).toHaveFocus();
    expect(within(dialog).getByLabelText(/^Unit cost/)).toHaveValue("180.00");

    await user.type(within(dialog).getByLabelText(/^Quantity received/), "24");
    expect(within(dialog).getByText("66")).toBeInTheDocument();

    const unitCost = within(dialog).getByLabelText(/^Unit cost/);
    await user.clear(unitCost);
    await user.type(unitCost, "185");
    expect(within(dialog).getByText("₹185.00")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/becomes the latest cost for future sales/),
    ).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Note"), "Invoice 2026-114");
    await user.click(within(dialog).getByRole("button", { name: "Restock" }));

    await waitFor(() =>
      expect(posted).toEqual({
        quantity: 24,
        unit_cost_paise: 18500,
        note: "Invoice 2026-114",
      }),
    );

    expect(await screen.findByText("Stock updated")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(detailCalls).toBeGreaterThan(1));
    await waitFor(() => expect(movementCalls).toBeGreaterThan(1));

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: inventoryQueryKeys.products }),
    );
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: inventoryQueryKeys.dashboard }),
    );
  });

  it("validates quantity and cost and never calls the API with invalid input", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 });
    let posts = 0;

    mockProfile();
    mockHistory(product);
    server.use(
      http.get(detailUrl(product.id), () => HttpResponse.json({ data: product })),
      http.post(`${detailUrl(product.id)}/stock-in`, () => {
        posts += 1;
        return HttpResponse.json({ product, movement: null });
      }),
    );

    const user = userEvent.setup();
    renderDetail();
    await user.click(await screen.findByRole("button", { name: "Restock" }));
    const dialog = await screen.findByRole("dialog", { name: "Restock Chibi Tote Bag" });

    await user.click(within(dialog).getByRole("button", { name: "Restock" }));
    expect(within(dialog).getByText("Enter the quantity received.")).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/^Quantity received/), "0");
    await user.clear(within(dialog).getByLabelText(/^Unit cost/));
    await user.type(within(dialog).getByLabelText(/^Unit cost/), "abc");
    await user.click(within(dialog).getByRole("button", { name: "Restock" }));

    expect(within(dialog).getByText("Enter a whole number from 1 to 100,000.")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Enter a valid rupee amount, for example 399.00."),
    ).toBeInTheDocument();
    expect(posts).toBe(0);
  });

  it("keeps the dialog open after an error and allows a retry", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 });
    let attempts = 0;

    mockProfile();
    mockHistory(product);
    server.use(
      http.get(detailUrl(product.id), () => HttpResponse.json({ data: product })),
      http.post(`${detailUrl(product.id)}/stock-in`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The stock service is unavailable.",
                request_id: "req-restock-500",
              },
            },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          product: { ...product, stock_quantity: 44 },
          movement: makeMovement({
            movement_type: "stock_in",
            quantity_delta: 2,
            balance_after: 44,
            unit_cost_paise: 18000,
          }),
        });
      }),
    );

    const user = userEvent.setup();
    renderDetail();
    await user.click(await screen.findByRole("button", { name: "Restock" }));
    const dialog = await screen.findByRole("dialog", { name: "Restock Chibi Tote Bag" });

    await user.type(within(dialog).getByLabelText(/^Quantity received/), "2");
    await user.click(within(dialog).getByRole("button", { name: "Restock" }));

    expect(
      await within(dialog).findByText("The stock service is unavailable."),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Request ID: req-restock-500")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBe(dialog);

    await user.click(within(dialog).getByRole("button", { name: "Restock" }));
    expect(await screen.findByText("Stock updated")).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("traps focus, closes on Escape, restores the trigger and uses the mobile sheet shell", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 });

    mockProfile();
    mockHistory(product);
    server.use(http.get(detailUrl(product.id), () => HttpResponse.json({ data: product })));

    const user = userEvent.setup();
    renderDetail();
    const trigger = await screen.findByRole("button", { name: "Restock" });
    trigger.focus();
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: "Restock Chibi Tote Bag" });
    expect(dialog).toHaveClass("max-sm:bottom-0");
    expect(within(dialog).getByLabelText(/^Quantity received/)).toHaveFocus();

    for (let step = 0; step < 4; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe("adjust stock dialog — Owner and Staff", () => {
  it("lets Staff adjust with a signed delta and never sends cost", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 });
    let posted: unknown = null;

    mockProfile("staff");
    mockHistory(product, true);
    server.use(
      http.get(detailUrl(product.id), () => HttpResponse.json({ data: staffProduct(product) })),
      http.post(`${detailUrl(product.id)}/adjustments`, async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({
          product: staffProduct({ ...product, stock_quantity: 40 }),
          movement: makeMovement({
            movement_type: "adjustment",
            quantity_delta: -2,
            balance_after: 40,
            reason: "damage",
            note: "Torn handle",
          }),
        });
      }),
    );

    const user = userEvent.setup();
    renderDetail();

    expect(await screen.findByRole("button", { name: "Adjust stock" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Restock" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog", { name: "Adjust stock" });

    expect(within(dialog).getByRole("radio", { name: "Decrease" })).toBeChecked();
    await user.type(within(dialog).getByLabelText(/^Quantity/), "2");
    expect(within(dialog).getByText("40")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Adjust stock" }));
    expect(within(dialog).getByText("Choose a reason.")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("combobox", { name: /^Reason/ }));
    await user.click(await screen.findByRole("option", { name: "Damage" }));
    await user.type(within(dialog).getByLabelText("Note"), "Torn handle");
    await user.click(within(dialog).getByRole("button", { name: "Adjust stock" }));

    await waitFor(() =>
      expect(posted).toEqual({
        quantity_delta: -2,
        reason: "damage",
        note: "Torn handle",
      }),
    );
    expect(await screen.findByText("Stock adjusted")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows a terracotta guard and disables submit when the result would be negative", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 3 });

    mockProfile();
    mockHistory(product);
    server.use(http.get(detailUrl(product.id), () => HttpResponse.json({ data: product })));

    const user = userEvent.setup();
    renderDetail();
    await user.click(await screen.findByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog", { name: "Adjust stock" });

    await user.type(within(dialog).getByLabelText(/^Quantity/), "5");
    expect(
      within(dialog).getByText("Stock cannot go below zero. Reduce the quantity."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Adjust stock" })).toBeDisabled();

    await user.click(within(dialog).getByRole("radio", { name: "Increase" }));
    expect(within(dialog).getByText("8")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Adjust stock" })).toBeEnabled();
  });

  it("requires a note when the reason is Other", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 10 });
    let posted: unknown = null;

    mockProfile();
    mockHistory(product);
    server.use(
      http.get(detailUrl(product.id), () => HttpResponse.json({ data: product })),
      http.post(`${detailUrl(product.id)}/adjustments`, async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({
          product: { ...product, stock_quantity: 9 },
          movement: makeMovement({
            movement_type: "adjustment",
            quantity_delta: -1,
            balance_after: 9,
            reason: "other",
            note: "Mystery unit",
          }),
        });
      }),
    );

    const user = userEvent.setup();
    renderDetail();
    await user.click(await screen.findByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog", { name: "Adjust stock" });

    await user.type(within(dialog).getByLabelText(/^Quantity/), "1");
    await user.click(within(dialog).getByRole("combobox", { name: /^Reason/ }));
    await user.click(await screen.findByRole("option", { name: "Other" }));
    await user.click(within(dialog).getByRole("button", { name: "Adjust stock" }));

    expect(within(dialog).getByText("Add a note for this adjustment.")).toBeInTheDocument();
    expect(posted).toBeNull();

    await user.type(within(dialog).getByLabelText("Note"), "Mystery unit");
    await user.click(within(dialog).getByRole("button", { name: "Adjust stock" }));

    await waitFor(() => expect(posted).not.toBeNull());
    expect(await screen.findByText("Stock adjusted")).toBeInTheDocument();
  });
});

describe("stock action deep links", () => {
  it("opens restock for the Owner and adjust for Staff", async () => {
    const product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 });
    navigationMockState.searchParams = new URLSearchParams("action=restock");
    mockProfile();
    mockHistory(product);
    server.use(http.get(detailUrl(product.id), () => HttpResponse.json({ data: product })));

    const owner = renderDetail();
    expect(
      await screen.findByRole("dialog", { name: "Restock Chibi Tote Bag" }),
    ).toBeInTheDocument();
    owner.unmount();

    navigationMockState.searchParams = new URLSearchParams("action=adjust");
    mockProfile("staff");
    mockHistory(product, true);
    server.use(
      http.get(detailUrl(product.id), () => HttpResponse.json({ data: staffProduct(product) })),
    );
    renderDetail();

    expect(await screen.findByRole("dialog", { name: "Adjust stock" })).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Restock Chibi Tote Bag" }),
    ).not.toBeInTheDocument();
  });
});
