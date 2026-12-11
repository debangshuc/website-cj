import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { HOODIE, PIN, TOTE, productListResponse } from "@/test/inventory-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { InventoryListPage } from "./inventory-list-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PRODUCTS_URL = `${API_BASE}/products`;
const CATEGORIES_URL = `${API_BASE}/categories`;
const META_URL = `${API_BASE}/meta`;

function mockOwnerList() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(CATEGORIES_URL, () =>
      HttpResponse.json({
        data: [
          { id: "cat-accessories", name: "Accessories", is_active: true },
          { id: "cat-apparel", name: "Apparel", is_active: true },
        ],
      }),
    ),
    http.get(PRODUCTS_URL, () => HttpResponse.json(productListResponse([TOTE, HOODIE, PIN]))),
  );
}

function mockStaffList() {
  server.use(
    http.get(ME_URL, () =>
      HttpResponse.json({ data: createTestProfile({ role: "staff", full_name: "Asha Staff" }) }),
    ),
    http.get(META_URL, () =>
      HttpResponse.json({
        data: { categories: [{ id: "cat-accessories", name: "Accessories" }] },
      }),
    ),
    http.get(PRODUCTS_URL, () =>
      HttpResponse.json(productListResponse([TOTE, HOODIE], { staff: true })),
    ),
  );
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<InventoryListPage />, { client: fake.client });
}

async function runAxe(container: HTMLElement) {
  return axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
}

function seriousOrCritical(violations: Awaited<ReturnType<typeof runAxe>>["violations"]) {
  return violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => node.target.join(" ")),
    }));
}

beforeEach(() => {
  navigationMockState.pathname = "/inventory";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("inventory accessibility", () => {
  it("has no serious or critical axe violations for the Owner list", async () => {
    mockOwnerList();
    renderPage();
    await screen.findByRole("table", { name: "Products" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the Staff list", async () => {
    mockStaffList();
    renderPage();
    await screen.findByRole("table", { name: "Products" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the empty state", async () => {
    mockOwnerList();
    server.use(
      http.get(PRODUCTS_URL, () =>
        HttpResponse.json(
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
        ),
      ),
    );
    renderPage();
    await screen.findByText("No products yet");

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the filter sheet open", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Products" });

    await user.click(screen.getByRole("button", { name: /^Filters/ }));
    await screen.findByRole("dialog", { name: "Filters" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });
});

describe("inventory keyboard behaviour", () => {
  it("focuses search with / and sorts from a header button", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole("table", { name: "Products" });

    await user.keyboard("/");
    expect(screen.getByRole("searchbox", { name: "Search products" })).toHaveFocus();

    const stockButton = within(table).getByRole("button", { name: "Stock" });
    stockButton.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByText("Sorted by Stock: low to high")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(table).getByRole("columnheader", { name: "Stock" })).toHaveAttribute(
        "aria-sort",
        "ascending",
      ),
    );
  });

  it("opens the row menu from the keyboard and restores focus on Escape", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole("table", { name: "Products" });

    const trigger = within(table).getByRole("button", { name: "Actions for Chibi Tote Bag" });
    trigger.focus();
    await user.keyboard("{Enter}");

    const menu = await screen.findByRole("menu");
    await waitFor(() =>
      expect(within(menu).getByRole("menuitem", { name: "View details" })).toHaveFocus(),
    );

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("traps focus in the filter sheet and restores the trigger", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Products" });

    const trigger = screen.getByRole("button", { name: /^Filters/ });
    trigger.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Filters" });

    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    for (let step = 0; step < 6; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.click(within(dialog).getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("closes the filter sheet with Escape", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Products" });

    const trigger = screen.getByRole("button", { name: /^Filters/ });
    trigger.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("dialog", { name: "Filters" });

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
