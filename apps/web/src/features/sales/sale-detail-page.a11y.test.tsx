import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { SALE_DETAIL, staffSaleDetail } from "@/test/sales-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { SaleDetailPage } from "./sale-detail-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 6_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const META_URL = `${API_BASE}/meta`;
const DETAIL_URL = `${API_BASE}/sales/${SALE_DETAIL.id}`;

function renderPage() {
  navigationMockState.pathname = `/sales/${SALE_DETAIL.id}`;
  navigationMockState.searchParams = new URLSearchParams();
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SaleDetailPage saleId={SALE_DETAIL.id} />, { client: fake.client });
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
  server.use(
    http.get(META_URL, () =>
      HttpResponse.json({
        data: {
          business: {
            business_name: "Retro Chibi",
            address: "12 Bun Lane, Kolkata 700001",
            phone: "+91 98765 43210",
            email: "hello@retrochibi.test",
            logo_url: null,
          },
          receipt: { receipt_footer: "Thank you for shopping with Retro Chibi." },
        },
      }),
    ),
  );
});

describe("sale detail accessibility", () => {
  it("has no serious or critical axe violations for the Owner", async () => {
    server.use(
      http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
      http.get(DETAIL_URL, () => HttpResponse.json({ data: SALE_DETAIL })),
    );
    renderPage();
    await screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the Staff view", async () => {
    server.use(
      http.get(ME_URL, () =>
        HttpResponse.json({
          data: createTestProfile({ role: "staff", full_name: "Asha Staff" }),
        }),
      ),
      http.get(DETAIL_URL, () => HttpResponse.json({ data: staffSaleDetail() })),
    );
    renderPage();
    await screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the void dialog open", async () => {
    server.use(
      http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
      http.get(DETAIL_URL, () => HttpResponse.json({ data: SALE_DETAIL })),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });

    await user.click(screen.getByRole("button", { name: "Void sale" }));
    await screen.findByRole("dialog", { name: "Void sale RC-000174?" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("traps focus in the void dialog and restores the trigger on Escape", async () => {
    server.use(
      http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
      http.get(DETAIL_URL, () => HttpResponse.json({ data: SALE_DETAIL })),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });

    const trigger = screen.getByRole("button", { name: "Void sale" });
    trigger.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Void sale RC-000174?" });

    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("traps Tab focus inside the void dialog", async () => {
    server.use(
      http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
      http.get(DETAIL_URL, () => HttpResponse.json({ data: SALE_DETAIL })),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });

    await user.click(screen.getByRole("button", { name: "Void sale" }));
    const dialog = await screen.findByRole("dialog", { name: "Void sale RC-000174?" });

    for (let step = 0; step < 5; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("labels the items table with a caption and scoped headers", async () => {
    server.use(
      http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
      http.get(DETAIL_URL, () => HttpResponse.json({ data: SALE_DETAIL })),
    );
    renderPage();
    await screen.findByRole("heading", { level: 1, name: /Sale RC-000174/ });

    const table = screen.getByRole("table", { name: "Items sold on RC-000174" });
    for (const header of within(table).getAllByRole("columnheader")) {
      expect(header).toHaveAttribute("scope", "col");
    }
  });
});
