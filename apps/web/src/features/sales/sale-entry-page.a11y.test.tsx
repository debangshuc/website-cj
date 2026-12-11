import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import {
  ENTRY_PIN,
  ENTRY_TOTE,
  PAYMENT_CARD,
  PAYMENT_UPI,
  entryProductsResponse,
  makeCreatedSale,
} from "@/test/sales-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { SaleEntryPage } from "./sale-entry-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 6_000 });

const API_BASE = getApiBaseUrl();

function mockOwner() {
  server.use(
    http.get(`${API_BASE}/me`, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(`${API_BASE}/payment-methods`, () =>
      HttpResponse.json({ data: [PAYMENT_UPI, PAYMENT_CARD] }),
    ),
    http.get(`${API_BASE}/products`, () =>
      HttpResponse.json(entryProductsResponse([ENTRY_TOTE, ENTRY_PIN])),
    ),
    http.post(`${API_BASE}/sales`, () =>
      HttpResponse.json({ data: makeCreatedSale() }, { status: 201 }),
    ),
  );
}

function mockStaff() {
  server.use(
    http.get(`${API_BASE}/me`, () =>
      HttpResponse.json({
        data: createTestProfile({ role: "staff", full_name: "Asha Staff" }),
      }),
    ),
    http.get(`${API_BASE}/meta`, () =>
      HttpResponse.json({ data: { payment_methods: [PAYMENT_UPI] } }),
    ),
    http.get(`${API_BASE}/products`, () => HttpResponse.json(entryProductsResponse([ENTRY_TOTE]))),
  );
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SaleEntryPage />, { client: fake.client });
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

async function addProduct(user: ReturnType<typeof userEvent.setup>, search: string, name: RegExp) {
  const input = screen.getByRole("combobox", { name: "Find products" });
  await user.clear(input);
  await user.type(input, search);
  await user.click(await screen.findByRole("option", { name }));
}

beforeEach(() => {
  navigationMockState.pathname = "/sales/new";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("record sale accessibility", () => {
  it("has no serious or critical axe violations on the empty form", async () => {
    mockOwner();
    renderPage();
    await screen.findByRole("combobox", { name: "Payment method" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with a populated cart", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("combobox", { name: "Payment method" });

    await addProduct(user, "tote", /Chibi Tote Bag/);
    fireEvent.change(screen.getByLabelText("Quantity for Chibi Tote Bag"), {
      target: { value: "2" },
    });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the confirmation dialog open", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("combobox", { name: "Payment method" });

    await addProduct(user, "tote", /Chibi Tote Bag/);
    fireEvent.change(screen.getByLabelText("Unit price for Chibi Tote Bag"), {
      target: { value: "299" },
    });
    await user.click(screen.getByTestId("summary-record-sale"));

    const dialog = await screen.findByRole("dialog", { name: "Record this sale?" });
    expect(within(dialog).getByText("Includes 1 price override.")).toBeInTheDocument();
    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for Staff", async () => {
    mockStaff();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("combobox", { name: "Payment method" });

    await addProduct(user, "tote", /Chibi Tote Bag/);

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });
});
