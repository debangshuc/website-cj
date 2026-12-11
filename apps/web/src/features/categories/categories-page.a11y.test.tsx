import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { CategoriesPage } from "./categories-page";
import type { Category } from "./types";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

const ME_URL = `${getApiBaseUrl()}/me`;
const CATEGORIES_URL = `${getApiBaseUrl()}/categories`;

function category(overrides: Partial<Category> & Pick<Category, "name">): Category {
  return {
    id: `cat-${overrides.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    description: null,
    is_active: true,
    product_count: 0,
    created_at: "2026-12-11T00:00:00Z",
    updated_at: "2026-12-11T00:00:00Z",
    ...overrides,
  };
}

const CATEGORIES = [
  category({
    name: "Accessories",
    description: "Bags, pins and small goods",
    product_count: 24,
  }),
  category({ name: "Vintage", description: "Retired prints", is_active: false }),
];

function renderPage() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(CATEGORIES_URL, () => HttpResponse.json({ data: CATEGORIES })),
  );

  const fake = createFakeSupabase(createTestSession());

  return renderWithAuth(<CategoriesPage />, { client: fake.client });
}

async function runAxe(container: HTMLElement) {
  return axe.run(container, {
    runOnly: {
      type: "tag",
      values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
    },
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
  navigationMockState.pathname = "/categories";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("categories accessibility", () => {
  it("has no serious or critical axe violations on the list", async () => {
    renderPage();
    await screen.findByRole("table", { name: "Categories" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations in the create dialog", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Categories" });

    await user.click(screen.getByRole("button", { name: "Add category" }));
    await screen.findByRole("dialog", { name: "Add category" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations in the blocked deactivate dialog", async () => {
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole("table", { name: "Categories" });

    await user.click(within(table).getByRole("button", { name: "Actions for Accessories" }));
    const menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "Deactivate" }));
    await screen.findByRole("dialog", { name: "Deactivate Accessories?" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });
});
