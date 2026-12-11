import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  TOTE,
  makeProduct,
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

function mockOwner(product = makeProduct({ name: "Chibi Tote Bag", stock_quantity: 0 })) {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(`${PRODUCTS_URL}/${TOTE.id}`, () => HttpResponse.json({ data: product })),
    http.get(`${PRODUCTS_URL}/${TOTE.id}/movements`, () =>
      HttpResponse.json(movementListResponse([])),
    ),
    http.get(`${PRODUCTS_URL}/${TOTE.id}/sales`, () => HttpResponse.json(salesListResponse([]))),
  );
}

function mockStaff() {
  server.use(
    http.get(ME_URL, () =>
      HttpResponse.json({
        data: createTestProfile({ role: "staff", full_name: "Asha Staff" }),
      }),
    ),
    http.get(`${PRODUCTS_URL}/${TOTE.id}`, () => HttpResponse.json({ data: staffProduct(TOTE) })),
    http.get(`${PRODUCTS_URL}/${TOTE.id}/movements`, () =>
      HttpResponse.json(movementListResponse([], { staff: true })),
    ),
    http.get(`${PRODUCTS_URL}/${TOTE.id}/sales`, () =>
      HttpResponse.json(salesListResponse([], { staff: true })),
    ),
  );
}

function renderDetail() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<ProductDetailPage productId={TOTE.id} />, { client: fake.client });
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
  navigationMockState.pathname = `/inventory/${TOTE.id}`;
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("product detail accessibility", () => {
  it("has no serious or critical axe violations for the Owner detail", async () => {
    mockOwner();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the Staff detail", async () => {
    mockStaff();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the archive dialog open", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    await user.click(screen.getByRole("button", { name: "Archive" }));
    await screen.findByRole("dialog", { name: "Archive Chibi Tote Bag?" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("moves between tabs with arrow keys", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    const stockTab = screen.getByRole("tab", { name: "Stock history" });
    stockTab.focus();
    await user.keyboard("{ArrowRight}");

    expect(await screen.findByText("This product has not been sold yet.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Sales history" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("has no serious or critical axe violations with the restock dialog open", async () => {
    mockOwner(makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 }));
    const user = userEvent.setup();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    await user.click(screen.getByRole("button", { name: "Restock" }));
    await screen.findByRole("dialog", { name: "Restock Chibi Tote Bag" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the adjustment dialog open", async () => {
    mockOwner(makeProduct({ name: "Chibi Tote Bag", stock_quantity: 42 }));
    const user = userEvent.setup();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    await user.click(screen.getByRole("button", { name: "Adjust stock" }));
    await screen.findByRole("dialog", { name: "Adjust stock" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("traps focus in the archive dialog and restores the trigger on Escape", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderDetail();
    await screen.findByRole("heading", { name: "Chibi Tote Bag" });

    const trigger = screen.getByRole("button", { name: "Archive" });
    trigger.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Archive Chibi Tote Bag?" });

    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus(),
    );

    for (let step = 0; step < 4; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
