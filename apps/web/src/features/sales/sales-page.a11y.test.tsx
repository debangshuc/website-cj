import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  PAYMENT_BANK,
  PAYMENT_CARD,
  PAYMENT_UPI,
  SALE_A,
  SALE_B,
  SALE_VOID,
  salesListResponse,
} from "@/test/sales-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { SalesListPage } from "./sales-list-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const SALES_URL = `${API_BASE}/sales`;
const PAYMENTS_URL = `${API_BASE}/payment-methods`;
const META_URL = `${API_BASE}/meta`;

function mockOwnerList() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(PAYMENTS_URL, () =>
      HttpResponse.json({ data: [PAYMENT_UPI, PAYMENT_CARD, PAYMENT_BANK] }),
    ),
    http.get(SALES_URL, () => HttpResponse.json(salesListResponse([SALE_A, SALE_B, SALE_VOID]))),
  );
}

function mockStaffList() {
  server.use(
    http.get(ME_URL, () =>
      HttpResponse.json({ data: createTestProfile({ role: "staff", full_name: "Asha Staff" }) }),
    ),
    http.get(META_URL, () =>
      HttpResponse.json({ data: { payment_methods: [PAYMENT_UPI, PAYMENT_CARD] } }),
    ),
    http.get(SALES_URL, () =>
      HttpResponse.json(salesListResponse([SALE_A, SALE_B], { staff: true })),
    ),
  );
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SalesListPage />, { client: fake.client });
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
  navigationMockState.pathname = "/sales";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("sales accessibility", () => {
  it("has no serious or critical axe violations for the Owner list", async () => {
    mockOwnerList();
    renderPage();
    await screen.findByRole("table", { name: "Sales" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the Staff list", async () => {
    mockStaffList();
    renderPage();
    await screen.findByRole("table", { name: "Sales" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the empty state", async () => {
    mockOwnerList();
    server.use(
      http.get(SALES_URL, () =>
        HttpResponse.json(
          salesListResponse([], {
            meta: { total: 0, total_pages: 0 },
            summary: {
              sales_count: 0,
              units_count: 0,
              revenue_paise: 0,
              gross_profit_paise: 0,
            },
          }),
        ),
      ),
    );
    renderPage();
    await screen.findByText("No sales recorded yet");

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the filter sheet open", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Sales" });

    await user.click(screen.getByRole("button", { name: /^Filters/ }));
    await screen.findByRole("dialog", { name: "Filters" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });
});

describe("sales keyboard behaviour", () => {
  it("focuses search with / and sorts from a header button", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole("table", { name: "Sales" });

    await user.keyboard("/");
    expect(screen.getByRole("searchbox", { name: "Search sales" })).toHaveFocus();

    const totalButton = within(table).getByRole("button", { name: "Total" });
    totalButton.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByText("Sorted by Highest total")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(table).getByRole("columnheader", { name: "Total" })).toHaveAttribute(
        "aria-sort",
        "descending",
      ),
    );
  });

  it("opens the row menu from the keyboard and restores focus on Escape", async () => {
    mockOwnerList();
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole("table", { name: "Sales" });

    const trigger = within(table).getByRole("button", { name: "Actions for RC-000174" });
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
    await screen.findByRole("table", { name: "Sales" });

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
    await screen.findByRole("table", { name: "Sales" });

    const trigger = screen.getByRole("button", { name: /^Filters/ });
    trigger.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("dialog", { name: "Filters" });

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("operates the product combobox with the keyboard", async () => {
    mockOwnerList();
    server.use(
      http.get(`${API_BASE}/products`, () =>
        HttpResponse.json({
          data: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              name: "Chibi Tote Bag",
              sku: "SKU-TOTE",
            },
          ],
          meta: { page: 1, page_size: 20, total: 1, total_pages: 1 },
          summary: {
            total_products: 1,
            in_stock: 1,
            low_stock: 0,
            out_of_stock: 0,
            inventory_value_paise: 0,
          },
        }),
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Sales" });

    const combobox = screen.getByRole("combobox", { name: "Product" });
    combobox.focus();
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(combobox).toHaveAttribute("aria-expanded", "true"));

    await screen.findByRole("option", { name: /Chibi Tote Bag/ });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(combobox).toHaveAttribute("aria-expanded", "false"));
  });
});
